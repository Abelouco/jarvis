import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import time
import wave

base = Path(sys.argv[1]).resolve()
worker = Path(__file__).resolve().parents[1] / 'src-tauri' / 'src' / 'voz_firme_worker.py'
cmd = [str(base / 'python.exe'), '-B', '-X', 'utf8', '-c', worker.read_text(encoding='utf-8'), str(base)]
fala = 'Senhor, o diagnóstico está concluído. O sistema voltou ao normal. A máquina de café, por outro lado, segue fazendo exigências.'
pedidos = [fala, '', 'Tudo pronto, senhor. Deseja que eu prossiga?']
inicio = time.perf_counter()
with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
    payload = ''.join(json.dumps({'texto': x}, ensure_ascii=False) + '\n' for x in pedidos).encode('utf-8')
    result, errors = proc.communicate(payload, timeout=30)
    assert proc.returncode == 0, errors.decode('utf-8', 'replace')
stream = io.BytesIO(result)
assert stream.read(7) == b'FIRME1\n'
wav1 = None
for i, pergunta in enumerate(pedidos):
    tam = struct.unpack('<I', stream.read(4))[0]
    if not pergunta:
        assert tam == 0
        continue
    audio = stream.read(tam)
    assert len(audio) == tam and 44 < tam < 8 * 1024 * 1024
    with wave.open(io.BytesIO(audio)) as fr:
        assert (fr.getnchannels(), fr.getsampwidth(), fr.getframerate()) == (1, 2, 24_000)
        assert fr.getnframes() > 24_000
        frames = fr.readframes(fr.getnframes())
        if i == 0:
            wav1 = frames
assert stream.read() == b''
if len(sys.argv) > 2:
    with wave.open(sys.argv[2], 'rb') as ref:
        assert len(wav1) == ref.getnframes() * 2
        ref_pcm = ref.readframes(ref.getnframes())
    diverge = max(abs(a[0] - b[0]) for a, b in zip(struct.iter_unpack('<h', ref_pcm), struct.iter_unpack('<h', wav1)))
    assert diverge <= 4, diverge
    print(f'Prévia aprovada reproduzida: divergência máxima {diverge} LSB')
print(f'Motor portátil: 2 falas UTF-8, erro vazio, protocolo e WAV válidos; total {time.perf_counter()-inicio:.2f}s')
