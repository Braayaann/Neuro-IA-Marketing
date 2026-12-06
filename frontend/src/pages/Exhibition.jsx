import React, { useState, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { Camera, Check, Play, ShieldCheck, Square, Target } from "lucide-react";
import { api, post } from "../api";
import { EMO, REASONS, secs } from "../config";
import { Brand, Button, ErrorBox } from "../components/ui";
import { studyColumns } from "../layout";
import { AdGrid } from "../components/AdGrid";
import { StudyAdEditor } from "./Sessions";

function Exhibition({ id, ownerId, ads, onAdSaved, onStudySaved, onExit, onBack, themeControl }) {
  const [study, setStudy] = useState(null),
    [editingAds, setEditingAds] = useState(false),
    [error, setError] = useState(""),
    [stream, setStream] = useState(null),
    [captureReady, setCaptureReady] = useState(false),
    [devices, setDevices] = useState([]),
    [camera, setCamera] = useState(""),
    [busy, setBusy] = useState(false),
    [phase, setPhase] = useState("setup"),
    [target, setTarget] = useState(0),
    [count, setCount] = useState(0),
    [pointPaused, setPointPaused] = useState(false),
    [sample, setSample] = useState(null),
    [elapsed, setElapsed] = useState(0),
    [status, setStatus] = useState(null);
  const video = useRef(),
    preview = useRef(),
    canvas = useRef(),
    alive = useRef(true),
    cancel = useRef(false),
    seq = useRef(0),
    startTime = useRef(0),
    inflight = useRef(null),
    display = useRef(),
    calibrationArea = useRef(),
    calibratedArea = useRef(null),
    streamRef = useRef(null);
  const targets = [0.12, 0.5, 0.88].flatMap((y) =>
    [0.12, 0.5, 0.88].map((x) => [x, y]),
  );
  useEffect(() => {
    alive.current = true;
    Promise.all([api("/studies/" + id), api("/vision/status")])
      .then(([s, v]) => {
        setStudy(s);
        setStatus(v);
        if (["completed", "cancelled"].includes(s.status)) onExit(id);
        if (s.status === "running")
          setError(
            "Esta sesión quedó abierta. Finalízala y crea una nueva para recalibrar.",
          );
      })
      .catch((e) => setError(e.message));
    return () => {
      alive.current = false;
      cancel.current = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [id]);
  useEffect(() => {
    if (video.current && video.current.srcObject !== stream) {
      video.current.srcObject = stream;
    }
    if (preview.current && preview.current.srcObject !== stream) {
      preview.current.srcObject = stream;
    }
  }, [stream, phase, study]);
  async function connect() {
    setBusy(true);
    setError("");
    setCaptureReady(false);
    setPhase("setup");
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("La cámara requiere localhost o HTTPS.");
      const s = await navigator.mediaDevices.getUserMedia({
        video: camera
          ? {
              deviceId: { exact: camera },
              width: { ideal: 640 },
              height: { ideal: 480 },
            }
          : { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!alive.current) {
        s.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = s;
      setStream(s);
      const track = s.getVideoTracks()[0];
      track.addEventListener("mute", () => setCaptureReady(false));
      track.addEventListener("unmute", () => {
        if (streamRef.current === s) setCaptureReady(Boolean(video.current?.videoWidth));
      });
      track.addEventListener("ended", () => {
        if (streamRef.current !== s) return;
        setCaptureReady(false);
        setError("La cámara se desconectó. Durante la preparación, reconéctala y repite la calibración.");
        setPhase((current) => current === "running" ? current : "setup");
        cancel.current = true;
      });
      setDevices(
        (await navigator.mediaDevices.enumerateDevices()).filter(
          (d) => d.kind === "videoinput",
        ),
      );
      setCamera(s.getVideoTracks()[0].getSettings().deviceId || "");
    } catch (e) {
      setStream(null);
      setError(
        e.name === "NotAllowedError"
          ? "Permite el acceso a la cámara en tu navegador."
          : e.name === "NotReadableError"
            ? "La cámara está ocupada. Cierra otras aplicaciones de vídeo."
            : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function frame() {
    if (!streamRef.current?.active || streamRef.current.getVideoTracks()[0]?.muted || !video.current?.videoWidth)
      throw new Error("La cámara no está lista.");
    const c = canvas.current,
      v = video.current;
    c.width = 640;
    c.height = Math.round((v.videoHeight / v.videoWidth) * 640);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    return new Promise((resolve, reject) =>
      c.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error("No se pudo capturar el fotograma.")),
        "image/jpeg",
        0.8,
      ),
    );
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function calibrate(resumePoint = false) {
    if (!captureReady || busy) return;
    setBusy(true);
    setError("");
    setPointPaused(false);
    cancel.current = false;
    try {
      if (!resumePoint && display.current.requestFullscreen && !document.fullscreenElement) {
        // Si el navegador deniega pantalla completa, se usa la misma ventana en ambas fases.
        await display.current.requestFullscreen().catch(() => {});
      }
      if (cancel.current || !alive.current) return;
      if (!resumePoint) {
        flushSync(() => {
          setPhase("calibrating");
          setTarget(0);
          setCount(0);
          setSample(null);
        });
        const area = calibrationArea.current.getBoundingClientRect();
        calibratedArea.current = { width: Math.round(area.width), height: Math.round(area.height) };
        await post(`/studies/${id}/calibration/start`, {
          ...calibratedArea.current,
          camera_id: camera,
        });
        if (cancel.current || !alive.current) return;
        setStudy((current) => ({ ...current, status: "calibrating" }));
      }
      const first = resumePoint ? target : 0;
      for (let i = first; i < targets.length; i++) {
        if (cancel.current || !alive.current) return;
        let n = resumePoint && i === first ? count : 0;
        setTarget(i);
        setCount(n);
        setSample(null);
        await sleep(800);
        const t = performance.now();
        let lastProgress = t;
        while (
          (n < 10 || performance.now() - t < 2000) &&
          performance.now() - lastProgress < 5000 &&
          performance.now() - t < 14000
        ) {
          if (cancel.current || !alive.current) return;
          const form = new FormData();
          form.append("target", String(i));
          form.append("frame", await frame(), "frame.jpg");
          if (cancel.current || !alive.current) return;
          const r = await post(`/studies/${id}/calibration/sample`, form);
          if (cancel.current || !alive.current) return;
          if (r.count > n) lastProgress = performance.now();
          n = r.count;
          setCount(n);
          setSample(r);
          await sleep(80);
        }
        if (cancel.current || !alive.current) return;
        if (n < 10) {
          setPointPaused(true);
          return;
        }
      }
      const s = await post(`/studies/${id}/calibration/finish`);
      if (alive.current && !cancel.current) {
        setStudy(s);
        setPhase("ready");
        setSample(null);
      }
    } catch (e) {
      if (!alive.current || cancel.current) return;
      setError(e.message);
      setPhase("setup");
      if (document.fullscreenElement)
        await document.exitFullscreen().catch(() => {});
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function run() {
    if (startRequirements.length || busy) return;
    setError("");
    setBusy(true);
    try {
      const track = streamRef.current?.getVideoTracks()[0];
      if (track?.readyState !== "live" || track.muted)
        throw new Error("Conecta una cámara con señal antes de iniciar.");
      const s = await post(`/studies/${id}/start`);
      setStudy(s);
      setPhase("running");
      startTime.current = performance.now();
      cancel.current = false;
      seq.current = 0;
      const loop = (async () => {
        try {
          while (!cancel.current && alive.current) {
            const captured = (performance.now() - startTime.current) / 1000;
            const form = new FormData();
            form.append("seq", String(seq.current++));
            form.append("elapsed", String(captured));
            form.append("frame", await frame(), "frame.jpg");
            setSample(await post(`/studies/${id}/observations`, form));
            setElapsed(captured);
            await sleep(180);
          }
        } catch (e) {
          if (alive.current) {
            cancel.current = true;
            setError(e.message);
          }
        }
      })();
      inflight.current = loop;
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    setBusy(true);
    cancel.current = true;
    try {
      await inflight.current;
      await post(`/studies/${id}/stop`);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (document.fullscreenElement) await document.exitFullscreen();
      onExit(id);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  useEffect(() => {
    const visibility = () => {
      if (document.hidden && phase === "calibrating") {
        cancel.current = true;
        setPhase("setup");
        setError("La calibración se interrumpió al ocultar la pestaña. Vuelve a iniciarla.");
      }
      if (document.hidden && phase === "running") {
        cancel.current = true;
        setError(
          "La pestaña dejó de estar visible. Finaliza la sesión para revisar lo registrado.",
        );
      }
    };
    const resize = () => {
      if (
        ["running", "ready", "calibrating"].includes(phase) &&
        !document.fullscreenElement
      ) {
        cancel.current = true;
        setError(
          "Saliste de pantalla completa. Para conservar la geometría, finaliza esta sesión o repite la calibración.",
        );
        if (phase === "calibrating" || phase === "ready") setPhase("setup");
      }
    };
    const windowResize = () => {
      if (!["ready", "calibrating", "running"].includes(phase) || !calibratedArea.current) return;
      const header = display.current.querySelector(".exhibitheader").getBoundingClientRect();
      if (Math.round(header.width) === calibratedArea.current.width &&
          Math.round(window.innerHeight - header.height) === calibratedArea.current.height) return;
      cancel.current = true;
      setError("Cambió el área de exhibición. Repite la calibración o finaliza la sesión en curso.");
      if (phase !== "running") setPhase("setup");
    };
    window.addEventListener("resize", windowResize);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", resize);
    return () => {
      window.removeEventListener("resize", windowResize);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", resize);
    };
  }, [phase]);
  if (!study)
    return (
      <div className="boot">
        <Brand />
        <ErrorBox message={error} />
        <p>Cargando sesión…</p>
        <Button className="secondary" onClick={onBack}>
          Volver
        </Button>
      </div>
    );
  const track = stream?.getVideoTracks()[0];
  const setupRequirements = [];
  if (!study.slots.length) setupRequirements.push("Selecciona al menos un anuncio.");
  if (!captureReady || track?.readyState !== "live" || track.muted)
    setupRequirements.push("Conecta una cámara con señal.");
  if (!status?.enabled || !status?.mediapipe)
    setupRequirements.push("Habilita el seguimiento de mirada con MediaPipe.");
  if (study.with_emotions && (!status?.weights || !status?.onnxruntime))
    setupRequirements.push("Carga el modelo de expresiones y ONNX Runtime.");
  const startRequirements = [...setupRequirements];
  if (phase !== "ready" || !study.calibrated || study.status !== "ready")
    startRequirements.push("Completa la calibración de mirada.");
  return (
    <div className="exhibition" ref={display}>
      {editingAds && (
        <StudyAdEditor study={study} ads={ads} onAdSaved={onAdSaved}
          onClose={() => setEditingAds(false)} onSave={(updated) => {
            setStudy(updated);
            onStudySaved(updated);
            setEditingAds(false);
          }} />
      )}
      <canvas ref={canvas} hidden />
      <video
        className="capturevideo"
        ref={video}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        onLoadedData={() => setCaptureReady(true)}
      />
      <header className="exhibitheader">
        <Brand />
        <div>
          <strong>{study.name}</strong>
          <small>
            Una persona · {study.slots.length} anuncio(s)
          </small>
        </div>
        <div className="exhibitactions">
          {phase === "running" && (
            <span className="recording">
              <i />
              {secs(elapsed)}
            </span>
          )}
          <Button
            className="secondary"
            disabled={busy && phase !== "calibrating"}
            icon={Square}
            onClick={stop}
          >
            {study.status === "running" ? "Finalizar sesión" : "Cancelar preparación"}
          </Button>
        </div>
      </header>
      <ErrorBox message={error} />
      {phase === "calibrating" ? (
        <div className="calibrationarea" ref={calibrationArea}>
          <div className="calibrationnote">
            <Target size={20} />
            <h2>{pointPaused ? "Faltan muestras en este punto" : "Sigue el punto con la mirada"}</h2>
            <p>
              Punto {target + 1} de {targets.length} · {Math.min(count, 10)}/10 muestras válidas
            </p>
            <small>
              {REASONS[sample?.reason] ||
                "Mantén la cabeza quieta y mira al centro del punto."}
            </small>
            {pointPaused && (
              <div className="calibrationretry">
                <Button onClick={() => calibrate(true)} disabled={!captureReady || busy}>Continuar este punto</Button>
                <small>Si cambiaste de postura, vuelve a empezar.</small>
                <Button className="secondary" onClick={() => calibrate()} disabled={!captureReady || busy}>Reiniciar calibración</Button>
              </div>
            )}
          </div>
          <div
            className="target"
            style={{
              left: targets[target][0] * 100 + "%",
              top: targets[target][1] * 100 + "%",
            }}
          >
            <span />
          </div>
          <div className="calibrationprogress">
            {targets.map((_, i) => (
              <i
                key={i}
                className={i < target ? "done" : i === target ? "current" : ""}
              />
            ))}
          </div>
        </div>
      ) : phase === "running" ? (
        <div className="exhibitstage">
          <AdGrid slots={study.slots} columns={studyColumns(study)} />
          <div className="livepill">
            <span className={"online " + (!sample?.valid ? "warning" : "")} />
            {sample?.valid
              ? "Mirada registrada"
              : REASONS[sample?.reason] || "Analizando…"}
            {sample?.emotion && (
              <>
                <span className="pilldivider" />
                {EMO[sample.emotion] || sample.emotion} ·{" "}
                {Math.round(sample.confidence * 100)}%
              </>
            )}
          </div>
        </div>
      ) : (
        <main className="setup">
          <div className="setupheading">
            {themeControl}
            <span className="eyebrow">ANTES DE EMPEZAR</span>
            <h1>
              {phase === "ready"
                ? "Todo listo para observar."
                : "Preparemos una buena sesión."}
            </h1>
            <p>
              {phase === "ready"
                ? "Mantén la misma posición. Los anuncios ocuparán el área calibrada."
                : "Coloca la cámara centrada arriba de la pantalla y verifica que se vea una sola persona."}
            </p>
          </div>
          <div className="setupgrid">
            <section className="panel">
              <div className="panelhead">
                <h2>Vista de cámara</h2>
                <Camera size={20} />
              </div>
              <div className="camerabox">
                {stream ? (
                  <video ref={preview} autoPlay playsInline muted />
                ) : (
                  <div>
                    <Camera size={38} />
                    <p>Tu cámara está desconectada</p>
                    <small>Actívala para preparar la calibración.</small>
                  </div>
                )}
              </div>
              {devices.length > 1 && (
                <label>
                  Cámara
                  <select
                    value={camera}
                    onChange={(e) => {
                      setCamera(e.target.value);
                      streamRef.current?.getTracks().forEach((t) => t.stop());
                      setStream(null);
                      setCaptureReady(false);
                      setPhase("setup");
                    }}
                  >
                    {devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button
                className="secondary full"
                onClick={connect}
                disabled={busy}
                icon={Camera}
              >
                {stream ? "Reconectar cámara" : "Conectar cámara"}
              </Button>
              <div className="checklist">
                <p>
                  <Check size={16} />
                  Una persona frente a la pantalla, aproximadamente a 1 m.
                </p>
                <p>
                  <Check size={16} />
                  Buena iluminación y ojos visibles.
                </p>
                <p>
                  <Check size={16} />
                  Recalibra si cambia la posición o el tamaño de pantalla.
                </p>
              </div>
            </section>
            <section className="panel">
              <div className="panelhead">
                <h2>Contenido de la sesión</h2>
                <span className="tinybadge">
                  {study.slots.length} anuncio(s)
                </span>
              </div>
              <div className="setuppreview">
                <AdGrid slots={study.slots} columns={studyColumns(study)} />
              </div>
              {phase === "setup" && study.status === "draft" &&
                study.owner_id === ownerId && (
                <Button className="secondary" disabled={busy} onClick={() => setEditingAds(true)}>
                  Modificar anuncios
                </Button>
              )}
              <div className="visionstatus">
                <span
                  className={"online " + (!status?.mediapipe ? "warning" : "")}
                />
                MediaPipe {status?.mediapipe ? "disponible" : "no disponible"}
                {study.with_emotions && (
                  <span>
                    {" "}
                    · EfficientNet-B2{" "}
                    {status?.weights && status?.onnxruntime
                      ? "disponible"
                      : "requiere pesos y ONNX Runtime"}
                  </span>
                )}
              </div>
              <div className="infobox">
                <ShieldCheck size={20} />
                <p>
                  La cámara se procesa en este servidor local. Guardamos
                  coordenadas y clasificaciones; las fotos y los vídeos no se
                  almacenan.
                </p>
              </div>
              {study.status === "running" ? (
                <Button className="full" onClick={stop}>
                  Finalizar sesión
                </Button>
              ) : (
                <>
                  <Button className="secondary full" icon={Target} onClick={() => calibrate()}
                    disabled={busy || setupRequirements.length > 0}>
                    {phase === "ready" ? "Repetir calibración" : "Calibrar mirada · 9 puntos"}
                  </Button>
                  <Button className="full" icon={Play} onClick={run}
                    aria-describedby={startRequirements.length ? "start-requirements" : undefined}
                    disabled={busy || startRequirements.length > 0}>
                    Iniciar exhibición
                  </Button>
                  {startRequirements.length > 0 && (
                    <ul id="start-requirements" className="small muted" aria-label="Pendiente para iniciar">
                      {startRequirements.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                  )}
                </>
              )}
            </section>
          </div>
        </main>
      )}
    </div>
  );
}

export { Exhibition };
