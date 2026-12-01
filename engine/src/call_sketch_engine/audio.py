"""Captura do audio do PC (loopback da saida padrao) e do microfone, cortada em frases."""

from __future__ import annotations

import logging
import queue
import threading
import warnings
from collections.abc import Callable

import numpy as np

CAPTURE_RATE = 48000
WHISPER_RATE = 16000

log = logging.getLogger(__name__)


def to_16k_mono(data: np.ndarray) -> np.ndarray:
    """48 kHz (mono ou estereo) -> 16 kHz mono float32. Media de 3 em 3: passa-baixa simples, ok pra voz."""
    mono = data.mean(axis=1) if data.ndim == 2 else data
    n = len(mono) // 3 * 3
    return mono[:n].reshape(-1, 3).mean(axis=1).astype(np.float32)


class PhraseChunker:
    """Junta blocos de audio e devolve uma frase inteira quando a pessoa faz uma pausa."""

    def __init__(
        self,
        block_sec: float = 0.25,
        silence_rms: float = 0.004,
        pause_sec: float = 0.8,
        min_sec: float = 0.5,
        max_sec: float = 15.0,
    ) -> None:
        self.block_sec = block_sec
        self.silence_rms = silence_rms
        self.pause_sec = pause_sec
        self.min_sec = min_sec
        self.max_sec = max_sec
        self.reset()

    def reset(self) -> None:
        self._buf: list[np.ndarray] = []
        self._preroll: np.ndarray | None = None
        self._silent_for = 0.0

    def feed(self, block: np.ndarray) -> np.ndarray | None:
        loud = float(np.sqrt(np.mean(block**2))) >= self.silence_rms
        if not self._buf:
            if loud:  # comecou a falar: inclui o bloco anterior pra nao comer a 1a silaba
                self._buf = [self._preroll, block] if self._preroll is not None else [block]
                self._silent_for = 0.0
            self._preroll = block
            return None

        self._buf.append(block)
        self._silent_for = 0.0 if loud else self._silent_for + self.block_sec
        dur = len(self._buf) * self.block_sec
        spoken = dur - self._silent_for  # sem contar a pausa do fim
        if (self._silent_for >= self.pause_sec and spoken >= self.min_sec) or dur >= self.max_sec:
            phrase = np.concatenate(self._buf)
            self.reset()
            return phrase
        if self._silent_for >= self.pause_sec:  # ruido curto, descarta
            self.reset()
        return None


class AudioCapture(threading.Thread):
    """Le um dispositivo continuamente e joga (quem, frase) na fila."""

    def __init__(
        self,
        who: str,
        device,
        out: queue.Queue[tuple[str, np.ndarray]],
        chunker: PhraseChunker,
        muted: threading.Event,
        stop: threading.Event,
        on_error: Callable[[str], None] = lambda _msg: None,
    ) -> None:
        super().__init__(name=f"capture-{who}", daemon=True)
        self.who, self.device, self.out, self.chunker = who, device, out, chunker
        self.muted, self.stop, self.on_error = muted, stop, on_error

    def run(self) -> None:
        try:
            self._run_soundcard()
        except Exception as e:
            # alguns fones/headsets USB usam um formato que o soundcard nao abre (AssertionError no
            # WASAPI); o miniaudio abre qualquer um. O loopback do sistema so existe no soundcard.
            if self.stop.is_set() or self.who == "call":
                log.exception("captura %s parou", self.who)
                self.on_error(f"parou de ouvir {self._label()}: {e.__class__.__name__}")
                return
            log.warning("soundcard nao abriu %s (%s); vai pelo miniaudio", self.who, e.__class__.__name__)
            try:
                self._run_miniaudio()
            except Exception as e2:
                log.exception("captura %s parou", self.who)
                name = getattr(self.device, "name", "?")
                self.on_error(f"não consegui ouvir {self._label()} ({name}): {e2}")

    def _label(self) -> str:
        return "o microfone" if self.who == "eu" else "o som da call"

    def _handle(self, block: np.ndarray) -> None:
        if self.muted.is_set():  # a propria voz do call-sketch esta tocando
            self.chunker.reset()
            return
        phrase = self.chunker.feed(block)
        if phrase is not None:
            self.out.put((self.who, phrase))

    def _run_soundcard(self) -> None:
        frames = int(CAPTURE_RATE * self.chunker.block_sec)
        with self.device.recorder(samplerate=CAPTURE_RATE) as rec:
            while not self.stop.is_set():
                self._handle(to_16k_mono(rec.record(numframes=frames)))

    def _run_miniaudio(self) -> None:
        import miniaudio

        name = getattr(self.device, "name", "")
        dev_id = next((d["id"] for d in miniaudio.Devices().get_captures() if d["name"] == name), None)
        size = int(WHISPER_RATE * self.chunker.block_sec)
        pending: list[np.ndarray] = []
        have = 0

        def sink():
            nonlocal have
            while True:
                data = yield
                chunk = np.frombuffer(data, dtype=np.float32)
                pending.append(chunk)
                have += len(chunk)
                while have >= size:
                    buf = np.concatenate(pending)
                    self._handle(buf[:size].copy())
                    rest = buf[size:]
                    pending[:] = [rest] if len(rest) else []
                    have = len(rest)

        capture = miniaudio.CaptureDevice(
            input_format=miniaudio.SampleFormat.FLOAT32, nchannels=1, sample_rate=WHISPER_RATE,
            buffersize_msec=100, device_id=dev_id,
        )
        gen = sink()
        next(gen)
        capture.start(gen)
        log.info("ouvindo %s pelo miniaudio", name or "o microfone padrao")
        try:
            self.stop.wait()
        finally:
            capture.close()


# dispositivos virtuais que trazem o som do sistema (no macOS nao existe loopback nativo)
VIRTUAL_LOOPBACK = ("blackhole", "loopback", "soundflower", "monitor of", ".monitor")


def _loopback(sc, speaker) -> object | None:
    """Captura do que sai na saida padrao. Windows (WASAPI) e Linux (Pulse/PipeWire) tem nativo."""
    for key in (getattr(speaker, "id", None), speaker.name):
        if key is None:
            continue
        try:
            return sc.get_microphone(id=str(key), include_loopback=True)
        except Exception:  # macOS nao suporta; outros podem nao achar pelo nome
            pass
    try:
        mics = sc.all_microphones(include_loopback=True)
    except Exception:
        mics = sc.all_microphones()
    for m in mics:
        if any(v in m.name.lower() for v in VIRTUAL_LOOPBACK):
            return m
    return None


def default_sources(mic: bool) -> list[tuple[str, object, str]]:
    """[(quem, dispositivo, nome)]: som do sistema (+ microfone padrao)."""
    import soundcard as sc

    # o soundcard religa os proprios avisos ao ser importado; desliga depois do import
    warnings.filterwarnings("ignore", message="data discontinuity")
    sources: list[tuple[str, object, str]] = []
    speaker = sc.default_speaker()
    call = _loopback(sc, speaker)
    if call is not None:
        sources.append(("call", call, call.name))
    else:
        log.warning("sem captura do som do sistema; no macOS instale o BlackHole (veja o README)")
    if mic:
        m = sc.default_microphone()
        sources.append(("eu", m, m.name))
    return sources


def list_devices() -> dict[str, list[str] | str]:
    import soundcard as sc

    return {
        "speakers": [s.name for s in sc.all_speakers()],
        "mics": [m.name for m in sc.all_microphones()],
        "default_speaker": sc.default_speaker().name,
        "default_mic": sc.default_microphone().name,
    }
