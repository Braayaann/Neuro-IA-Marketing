// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api, post } from "../api";
import { Exhibition } from "../pages/Exhibition";

vi.mock("../api", () => ({ api: vi.fn(), post: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete navigator.mediaDevices;
});

it("reanuda el primer punto inferior con sus muestras válidas y termina los nueve", async () => {
  vi.useFakeTimers();
  const study = { id: 15, name: "Prueba", status: "draft", slots: [{ id: 1, position: 0 }] };
  api.mockImplementation(async (path) => path === "/vision/status"
    ? { enabled: true, mediapipe: true } : study);
  const samples = Array(9).fill(0);
  let recovered = false;
  post.mockImplementation(async (path, form) => {
    if (path.endsWith("/start")) return { ok: true };
    if (path.endsWith("/finish")) {
      expect(samples.every(n => n >= 10)).toBe(true);
      return { ...study, calibrated: true, status: "ready" };
    }
    const i = Number(form.get("target"));
    if (i === 6 && samples[i] === 4 && !recovered)
      return { count: 4, reason: "apertura_insuficiente" };
    return { count: ++samples[i], reason: "" };
  });
  const track = Object.assign(new EventTarget(), { readyState: "live", getSettings: () => ({}), stop() {} });
  const stream = { active: true, getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: async () => stream, enumerateDevices: async () => [],
  } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(cb => cb(new Blob(["imagen"])));
  const { container } = render(<Exhibition id={15} />);
  await act(async () => {});
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Conectar cámara" })));
  const video = container.querySelector(".capturevideo");
  Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 480 } });
  fireEvent.loadedData(video);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Calibrar mirada/ })));
  // La señal se pierde tras cuatro muestras. Avisa antes del límite de 14 s.
  await act(async () => vi.advanceTimersByTimeAsync(24000));
  expect(screen.getByText(/Punto 7 de 9 · 4\/10/)).toBeTruthy();
  expect(screen.getByText(/apenas distingue la abertura/)).toBeTruthy();
  expect(container.querySelector(".target").style.top).toBe("88%");
  const previous = samples.slice(0, 6);
  recovered = true;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continuar este punto" })));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(samples.slice(0, 6)).toEqual(previous);
  expect(post.mock.calls.filter(([path]) => path.endsWith("/start"))).toHaveLength(1);
  expect(post.mock.calls.filter(([path]) => path.endsWith("/finish"))).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Iniciar exhibición" }).disabled).toBe(false);
});
