"""Descarga atomica de los pesos oficiales de EmotiEffLib."""
from pathlib import Path
from urllib.request import urlopen
import hashlib

URL = "https://github.com/sb-ai-lab/EmotiEffLib/raw/refs/heads/main/models/affectnet_emotions/onnx/enet_b2_7.onnx"
DESTINO = Path(__file__).resolve().parent / "pesos/enet_b2_7.onnx"
SHA256 = "7863032d8c0c0bc259aa0dd7b8ebf6b607af454e7a0ea82be2b37767914ecd0f"

def descargar():
    DESTINO.parent.mkdir(exist_ok=True)
    temporal = DESTINO.with_suffix(".download")
    try:
        with urlopen(URL, timeout=90) as response, temporal.open("wb") as output:
            while bloque := response.read(1024*1024):
                output.write(bloque)
        with temporal.open("rb") as archivo:
            if hashlib.file_digest(archivo, "sha256").hexdigest() != SHA256:
                raise ValueError("Los pesos no coinciden con el archivo verificado.")
        temporal.replace(DESTINO)
    finally:
        temporal.unlink(missing_ok=True)
    print(DESTINO)

if __name__ == "__main__":
    descargar()
