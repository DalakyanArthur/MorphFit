"""Local GigaAM v4. Read 16 kHz PCM from stdin without writing audio files."""
import sys
from pathlib import Path
base = Path(__file__).resolve().parents[1] / ".local-gigaam"
sys.path.insert(0,str(base / "v4-runtime"))
import numpy as np
audio = np.frombuffer(sys.stdin.buffer.read(), dtype="<i2").astype(np.float32) / 32768
if len(audio) < 4000 or np.max(np.abs(audio)) < 0.008:
    sys.exit(0)
# Retain a half-second margin around speech.
audible = np.flatnonzero(np.abs(audio) >= 0.003)
audio = audio[max(0, int(audible[0]) - 8000):int(audible[-1]) + 8001].copy()
import onnx_asr
import onnxruntime as rt
opts=rt.SessionOptions()
opts.intra_op_num_threads=4
model=onnx_asr.load_model("gigaam-v4-e2e-rnnt",path=base/"v4",
    quantization="int8",providers=["CPUExecutionProvider"],sess_options=opts)
# Keep short utterances intact. Split long audio near quiet frames.
chunks = []
while len(audio) > 25 * 16000:
    frames = audio[18*16000:25*16000].reshape(-1, 1600)
    boundary = 18*16000 + int(np.argmin(np.mean(frames**2, axis=1))) * 1600 + 800
    chunks.append(audio[:boundary])
    audio = audio[boundary:]
chunks.append(audio)
texts = []
for chunk in chunks:
    texts.append(model.recognize(chunk,sample_rate=16000).strip())
sys.stdout.buffer.write(" ".join(texts).strip().encode("utf-8"))
