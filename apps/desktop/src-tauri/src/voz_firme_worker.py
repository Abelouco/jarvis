import io
import json
import math
import sys
import wave

import numpy as np

LANG = "pt-br"
SPEED = 1.0
VOZ_A = "pm_alex"
VOZ_B = "pm_santa"
PESO_A = 0.65
PESO_B = 0.35
EQ_BANDAS = ((150.0, 1.6, 0.85), (760.0, -1.7, 0.9), (2800.0, 1.0, 0.9))
ALVO_RMS = 0.095
ALVO_PICO = 0.95


def coef_peaking(fs, f0, ganho_db, q):
    a = 10.0 ** (ganho_db / 40.0)
    w0 = 2.0 * math.pi * f0 / fs
    cos_w = math.cos(w0)
    alfa = math.sin(w0) / (2.0 * q)
    b0 = 1.0 + alfa * a
    b1 = -2.0 * cos_w
    b2 = 1.0 - alfa * a
    a0 = 1.0 + alfa / a
    a1 = -2.0 * cos_w
    a2 = 1.0 - alfa / a
    return b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0


def biquad_df1(x, coefs):
    b0, b1, b2, a1, a2 = coefs
    out = [0.0] * len(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xn in enumerate(x):
        yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = yn
        x2 = x1
        x1 = xn
        y2 = y1
        y1 = yn
    return out


def aplicar_eq(audio, fs):
    dados = audio.astype(np.float64).tolist()
    for f0, db, q in EQ_BANDAS:
        dados = biquad_df1(dados, coef_peaking(fs, f0, db, q))
    return np.asarray(dados, dtype=np.float64)


def normalizar(x):
    if x.size == 0:
        return x
    rms = float(np.sqrt(np.mean(x * x)))
    pico = float(np.max(np.abs(x)))
    if rms <= 1e-12 or pico <= 1e-12:
        return x
    ganho = min(ALVO_RMS / rms, ALVO_PICO / pico)
    return x * ganho


def para_wav(x, fs):
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(fs))
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def criar_kokoro(modelo, vozes):
    from kokoro_onnx import Kokoro

    if hasattr(Kokoro, "from_session"):
        try:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.inter_op_num_threads = 1
            sessao = ort.InferenceSession(
                modelo, sess_options=opts, providers=["CPUExecutionProvider"]
            )
            return Kokoro.from_session(sessao, vozes)
        except Exception:
            pass
    return Kokoro(modelo, vozes)


def main():
    saida = sys.stdout.buffer
    sys.stdout = sys.stderr  # garante que nenhum print vaze para o protocolo

    if len(sys.argv) < 2:
        return 2
    import os

    pasta = sys.argv[1]
    modelo = os.path.join(pasta, "modelo.onnx")
    vozes = os.path.join(pasta, "voices.bin")

    try:
        kokoro = criar_kokoro(modelo, vozes)
        estilo = PESO_A * kokoro.get_voice_style(VOZ_A) + PESO_B * kokoro.get_voice_style(VOZ_B)
    except Exception as e:
        print("falha ao inicializar: %s" % e, file=sys.stderr)
        return 1

    saida.write(b"FIRME1\n")
    saida.flush()

    for linha in sys.stdin.buffer:
        wav = b""
        try:
            texto = json.loads(linha.decode("utf-8")).get("texto")
            if isinstance(texto, str) and texto.strip():
                audio, fs = kokoro.create(texto, voice=estilo, speed=SPEED, lang=LANG)
                audio = np.asarray(audio, dtype=np.float64).reshape(-1)
                if audio.size:
                    wav = para_wav(normalizar(aplicar_eq(audio, fs)), fs)
        except Exception as e:
            print("erro: %s" % e, file=sys.stderr)
            wav = b""
        saida.write(len(wav).to_bytes(4, "little") + wav)
        saida.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
