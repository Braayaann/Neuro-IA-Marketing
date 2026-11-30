"""EfficientNet-B2 de EmotiEffLib con pesos ONNX de siete expresiones."""
from pathlib import Path
import cv2
import numpy as np
# Se conserva el orden utilizado por el historial y la interfaz del proyecto.
CLASES = ("Enojo", "Disgusto", "Miedo", "Alegria", "Tristeza", "Sorpresa", "Neutral")

class ClasificadorExpresiones:
    def __init__(self, ruta):
        import onnxruntime as ort
        ruta = Path(ruta)
        if not ruta.is_file():
            raise FileNotFoundError(f"Faltan los pesos de expresiones: {ruta}")
        opciones = ort.SessionOptions()
        opciones.intra_op_num_threads = 2
        opciones.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(ruta), sess_options=opciones, providers=["CPUExecutionProvider"])
        self.input_name = self.session.get_inputs()[0].name
        self.dispositivo = "CPU / ONNX Runtime"

    def predecir(self, rostro):
        if rostro is None or rostro.dtype != np.uint8 or rostro.ndim != 3 or rostro.shape[2] != 3 or rostro.size == 0:
            raise ValueError("Se requiere un recorte BGR uint8 de tres canales.")
        rgb = cv2.cvtColor(rostro, cv2.COLOR_BGR2RGB)
        imagen = cv2.resize(rgb, (260, 260)).astype(np.float32) / 255.0
        imagen = (imagen - np.array([.485,.456,.406], dtype=np.float32)) / np.array([.229,.224,.225], dtype=np.float32)
        tensor = np.ascontiguousarray(imagen.transpose(2,0,1)[None])
        logits = np.asarray(self.session.run(None, {self.input_name:tensor})[0]).reshape(-1)
        if logits.shape != (7,) or not np.isfinite(logits).all():
            raise ValueError("El modelo debe devolver siete logits finitos.")
        probabilidades = np.exp(logits-logits.max())
        probabilidades /= probabilidades.sum()
        return probabilidades[[0,1,2,3,5,6,4]]
