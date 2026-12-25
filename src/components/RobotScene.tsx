import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { RobotMood } from "../types/chat";

interface RobotSceneProps {
  mood: RobotMood;
  speechPulseRef: React.MutableRefObject<number>;
  onRobotTap?: () => void;
  className?: string;
}

const MOOD_COLORS: Record<
  RobotMood,
  {
    primary: string;
    secondary: string;
    accentHex: number;
    rimHex: number;
    label: string;
  }
> = {
  idle: {
    primary: "#38BDF8",
    secondary: "#6366F1",
    accentHex: 0x38bdf8,
    rimHex: 0x818cf8,
    label: "Siap membantu",
  },
  smile: {
    primary: "#60A5FA",
    secondary: "#A78BFA",
    accentHex: 0x60a5fa,
    rimHex: 0xa78bfa,
    label: "Senang bertemu Anda",
  },
  listening: {
    primary: "#06B6D4",
    secondary: "#2563EB",
    accentHex: 0x06b6d4,
    rimHex: 0x2563eb,
    label: "Mendengarkan...",
  },
  thinking: {
    primary: "#8B5CF6",
    secondary: "#3B82F6",
    accentHex: 0x8b5cf6,
    rimHex: 0x7c3aed,
    label: "Sedang berpikir...",
  },
  speaking: {
    primary: "#3B82F6",
    secondary: "#7C3AED",
    accentHex: 0x3b82f6,
    rimHex: 0x6366f1,
    label: "Berbicara...",
  },
  error: {
    primary: "#F59E0B",
    secondary: "#8B5CF6",
    accentHex: 0xf59e0b,
    rimHex: 0x8b5cf6,
    label: "Koneksi terganggu",
  },
};

// Reusable module-scoped math helpers to avoid per-frame GC allocations
const _tempColor = new THREE.Color();
const _tempMatrix = new THREE.Matrix4();
const _tempPos = new THREE.Vector3();
const _tempQuat = new THREE.Quaternion();
const _tempScale = new THREE.Vector3();
const _tempEuler = new THREE.Euler();

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.04,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, "rgba(37, 58, 128, 0.34)");
    grad.addColorStop(0.42, "rgba(76, 81, 191, 0.16)");
    grad.addColorStop(0.75, "rgba(124, 58, 237, 0.05)");
    grad.addColorStop(1, "rgba(124, 58, 237, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawFaceCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: {
    mood: RobotMood;
    blink: number; // 0 = open, 1 = closed
    mouthOpen: number; // 0..1
    gazeX: number; // -1..1
    gazeY: number; // -1..1
    elapsed: number;
  }
) {
  const { mood, blink, mouthOpen, gazeX, gazeY, elapsed } = opts;
  const palette = MOOD_COLORS[mood];

  // Deep glossy sapphire-obsidian visor screen backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, "#0A1024");
  bg.addColorStop(0.5, "#0B1533");
  bg.addColorStop(1, "#090D1F");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Soft ambient inner glow matching current mood
  const centerGlow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    30,
    width * 0.5,
    height * 0.48,
    width * 0.48
  );
  centerGlow.addColorStop(
    0,
    mood === "listening"
      ? "rgba(6, 182, 212, 0.24)"
      : mood === "thinking"
      ? "rgba(139, 92, 246, 0.22)"
      : mood === "error"
      ? "rgba(245, 158, 11, 0.16)"
      : "rgba(59, 130, 246, 0.18)"
  );
  centerGlow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal scan-line sheen (very delicate for futuristic visor texture)
  ctx.fillStyle = "rgba(255, 255, 255, 0.018)";
  for (let y = 0; y < height; y += 8) {
    ctx.fillRect(0, y, width, 1);
  }

  // Gaze offset
  const gx = gazeX * 20;
  const gy = -gazeY * 14;
  const leftEyeX = width * 0.31 + gx;
  const rightEyeX = width * 0.69 + gx;
  let eyeY = height * 0.44 + gy;

  if (mood === "thinking") {
    eyeY -= 12;
  }

  // Cute glowing cheeks when smiling or greeting
  if (mood === "smile" || mood === "idle" || mood === "speaking") {
    const blushAlpha = mood === "smile" ? 0.38 : 0.14;
    for (const cx of [width * 0.19 + gx * 0.5, width * 0.81 + gx * 0.5]) {
      const blush = ctx.createRadialGradient(
        cx,
        height * 0.63 + gy * 0.3,
        6,
        cx,
        height * 0.63 + gy * 0.3,
        48
      );
      blush.addColorStop(0, `rgba(167, 139, 250, ${blushAlpha})`);
      blush.addColorStop(0.55, `rgba(244, 114, 182, ${blushAlpha * 0.55})`);
      blush.addColorStop(1, "rgba(244, 114, 182, 0)");
      ctx.fillStyle = blush;
      ctx.beginPath();
      ctx.ellipse(cx, height * 0.63 + gy * 0.3, 52, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draw eyes
  const drawGlowingEye = (cx: number, cy: number, isLeft: boolean) => {
    ctx.save();
    ctx.translate(cx, cy);

    const openFactor = Math.max(0.06, 1 - blink);

    if (mood === "smile" && blink < 0.7) {
      // Happy crescent ^ ^ eyes
      ctx.shadowColor = palette.primary;
      ctx.shadowBlur = 28;
      ctx.strokeStyle = "#E0F2FE";
      ctx.lineWidth = 22;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 26, 52, Math.PI * 1.16, Math.PI * 1.84, false);
      ctx.stroke();

      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 26, 52, Math.PI * 1.18, Math.PI * 1.82, false);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (openFactor < 0.16) {
      // Natural closed blink line
      ctx.shadowColor = palette.primary;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = "#BAE6FD";
      ctx.lineWidth = 14;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-54, 4);
      ctx.quadraticCurveTo(0, 14, 54, 4);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const eyeRx = mood === "listening" ? 60 : 54;
    const eyeRyBase = mood === "listening" ? 72 : mood === "thinking" ? 58 : 66;
    const eyeRy = eyeRyBase * openFactor;

    // Slight expressive tilt on error
    if (mood === "error") {
      ctx.rotate(isLeft ? 0.18 : -0.18);
    }

    // Outer luminous eye halo
    ctx.shadowColor = palette.primary;
    ctx.shadowBlur = mood === "listening" ? 38 : 28;

    const eyeGrad = ctx.createLinearGradient(0, -eyeRy, 0, eyeRy);
    if (mood === "listening") {
      eyeGrad.addColorStop(0, "#E0F2FE");
      eyeGrad.addColorStop(0.45, "#22D3EE");
      eyeGrad.addColorStop(1, "#3B82F6");
    } else if (mood === "thinking") {
      eyeGrad.addColorStop(0, "#F3E8FF");
      eyeGrad.addColorStop(0.45, "#A78BFA");
      eyeGrad.addColorStop(1, "#3B82F6");
    } else if (mood === "error") {
      eyeGrad.addColorStop(0, "#FEF3C7");
      eyeGrad.addColorStop(0.5, "#FBBF24");
      eyeGrad.addColorStop(1, "#8B5CF6");
    } else {
      eyeGrad.addColorStop(0, "#E0F2FE");
      eyeGrad.addColorStop(0.42, "#38BDF8");
      eyeGrad.addColorStop(1, "#6366F1");
    }

    ctx.fillStyle = eyeGrad;
    ctx.beginPath();
    ctx.roundRect(-eyeRx, -eyeRy, eyeRx * 2, eyeRy * 2, Math.min(eyeRx, eyeRy) * 0.92);
    ctx.fill();

    // Inner bright iris core
    ctx.shadowBlur = 0;
    const coreGrad = ctx.createRadialGradient(
      0,
      -eyeRy * 0.1,
      4,
      0,
      0,
      eyeRx * 0.9
    );
    coreGrad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
    coreGrad.addColorStop(0.45, "rgba(186, 230, 253, 0.25)");
    coreGrad.addColorStop(1, "rgba(59, 130, 246, 0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, eyeRx * 0.72, eyeRy * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp playful specular catchlights
    if (openFactor > 0.35) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
      ctx.beginPath();
      ctx.ellipse(-eyeRx * 0.28, -eyeRy * 0.34, 15, 11, -0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
      ctx.beginPath();
      ctx.arc(eyeRx * 0.24, eyeRy * 0.24, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Listening concentric pulsing ring around eye
    if (mood === "listening") {
      const pulse = (Math.sin(elapsed * 5.2) + 1) * 0.5;
      ctx.strokeStyle = `rgba(103, 232, 249, ${0.22 + pulse * 0.35})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(
        -eyeRx - 12 - pulse * 5,
        -eyeRy - 12 - pulse * 5,
        (eyeRx + 12 + pulse * 5) * 2,
        (eyeRy + 12 + pulse * 5) * 2,
        Math.min(eyeRx, eyeRy) + 16
      );
      ctx.stroke();
    }

    ctx.restore();
  };

  drawGlowingEye(
    leftEyeX + (mood === "thinking" ? 10 : 0),
    eyeY,
    true
  );
  drawGlowingEye(
    rightEyeX + (mood === "thinking" ? 10 : 0),
    eyeY,
    false
  );

  // Thinking orbital dots on upper forehead corner
  if (mood === "thinking") {
    for (let i = 0; i < 3; i++) {
      const phase = elapsed * 4.5 - i * 0.75;
      const alpha = 0.25 + ((Math.sin(phase) + 1) / 2) * 0.75;
      const radius = 8 + ((Math.sin(phase) + 1) / 2) * 4;
      ctx.save();
      ctx.shadowColor = "#A78BFA";
      ctx.shadowBlur = 16;
      ctx.fillStyle = `rgba(196, 181, 253, ${alpha})`;
      ctx.beginPath();
      ctx.arc(width * 0.5 + (i - 1) * 34, height * 0.16, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Draw expressive mouth
  const mouthCx = width * 0.5 + gx * 0.45;
  const mouthCy = height * 0.74 + gy * 0.25;
  ctx.save();
  ctx.translate(mouthCx, mouthCy);
  ctx.shadowColor = palette.primary;
  ctx.shadowBlur = 20;

  if (mood === "speaking") {
    // Dynamic responsive equalizer + lip-sync mouth
    const open = THREE.MathUtils.clamp(mouthOpen, 0.12, 1);
    const w = 112 + open * 16;
    const h = 14 + open * 36;
    const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, "#38BDF8");
    grad.addColorStop(0.5, "#E0F2FE");
    grad.addColorStop(1, "#A78BFA");

    // Soft glowing talking mouth silhouette
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h * 0.5);
    ctx.fill();

    // Inner voice wave cutout bars for unmistakable futuristic talking read
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0B1533";
    const barCount = 5;
    const gap = 18;
    for (let i = 0; i < barCount; i++) {
      const offset = (i - (barCount - 1) / 2) * gap;
      const dist = 1 - Math.abs(i - 2) / 2.6;
      const barH = Math.max(
        4,
        h * (0.28 + open * 0.42 * dist * (0.65 + 0.35 * Math.sin(elapsed * 18 + i * 1.4)))
      );
      ctx.beginPath();
      ctx.roundRect(offset - 3.5, -barH / 2, 7, barH, 3.5);
      ctx.fill();
    }
  } else if (mood === "smile") {
    // Big cheerful smile
    ctx.strokeStyle = "#E0F2FE";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, -18, 54, Math.PI * 0.18, Math.PI * 0.82, false);
    ctx.stroke();

    ctx.fillStyle = "rgba(96, 165, 250, 0.28)";
    ctx.beginPath();
    ctx.arc(0, -18, 50, Math.PI * 0.18, Math.PI * 0.82, false);
    ctx.closePath();
    ctx.fill();
  } else if (mood === "listening") {
    // Attentive glowing acoustic ring / small "o" mouth
    const pulse = (Math.sin(elapsed * 6) + 1) * 0.5;
    const r = 18 + pulse * 5;
    ctx.strokeStyle = "#67E8F9";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(6, 182, 212, 0.35)";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === "thinking") {
    // Subtle curious tilted wavy mouth
    ctx.strokeStyle = "#C4B5FD";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-36, 4);
    ctx.quadraticCurveTo(-12, -8, 6, 4);
    ctx.quadraticCurveTo(22, 14, 38, -2);
    ctx.stroke();
  } else if (mood === "error") {
    // Gentle concerned wavy frown
    ctx.strokeStyle = "#FCD34D";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-40, 14);
    ctx.quadraticCurveTo(0, -10, 40, 14);
    ctx.stroke();
  } else {
    // Idle calm warm smile
    ctx.strokeStyle = "#BAE6FD";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-42, -2);
    ctx.quadraticCurveTo(0, 22, 42, -2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawChestCoreCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  mood: RobotMood,
  elapsed: number
) {
  const palette = MOOD_COLORS[mood];
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Dark backing circle
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, size * 0.48);
  bg.addColorStop(0, "#101B3F");
  bg.addColorStop(1, "#070B19");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Outer glowing energy arc
  const spin = mood === "thinking" ? elapsed * 2.8 : elapsed * 0.6;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(spin);
  ctx.shadowColor = palette.primary;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.36, 0, Math.PI * 1.45);
  ctx.stroke();

  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.27, Math.PI * 0.5, Math.PI * 1.3);
  ctx.stroke();
  ctx.restore();

  // Center AR monogram
  ctx.fillStyle = "#E0F2FE";
  ctx.font = "700 68px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = palette.primary;
  ctx.shadowBlur = 12;
  ctx.fillText("AR", cx, cy + 3);
}

export function RobotScene({
  mood,
  speechPulseRef,
  onRobotTap,
  className = "",
}: RobotSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef<RobotMood>(mood);
  const onTapRef = useRef(onRobotTap);
  const [webglFallback, setWebglFallback] = useState(false);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    onTapRef.current = onRobotTap;
  }, [onRobotTap]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL (SwiftShader / llvmpipe) only to calibrate rendering cost
    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement("canvas");
        const gl = probeCanvas.getContext("webgl2");
        if (!gl) return true;
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvasEl = renderer.domElement;
    canvasEl.style.display = "block";
    canvasEl.style.width = "100%";
    canvasEl.style.height = "100%";
    canvasEl.style.cursor = "pointer";
    canvasEl.setAttribute("aria-label", "Karakter 3D AR-BOT");
    container.appendChild(canvasEl);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const handleContextRestored = () => {
      setWebglFallback(false);
    };
    canvasEl.addEventListener("webglcontextlost", handleContextLost);
    canvasEl.addEventListener("webglcontextrestored", handleContextRestored);

    const scene = new THREE.Scene();

    // Procedural studio environment reflection map (makes ceramic & metallic trims gleam)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 0.45, 7.6);
    camera.lookAt(0, 0.15, 0);

    // 3-point warm/cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0xddd6fe, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.85);
    keyLight.position.set(3.8, 5.2, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 16;
      const d = 3.2;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    fillLight.position.set(-4.5, 2.0, 3.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 1.25);
    rimLight.position.set(-2.5, 3.6, -4.2);
    scene.add(rimLight);

    // Dynamic accent point light reacting to mood (listening glow / thinking aura)
    const auraLight = new THREE.PointLight(0x38bdf8, 1.2, 7.5, 2);
    auraLight.position.set(0, 0.5, 1.9);
    scene.add(auraLight);

    // Shared PBR Materials
    const ceramicWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8faff,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
    });

    const pearlInnerMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f8,
      roughness: 0.42,
      metalness: 0.12,
    });

    const cobaltTrimMat = new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      roughness: 0.26,
      metalness: 0.65,
      clearcoat: 0.5,
      clearcoatRoughness: 0.18,
    });

    const violetAccentMat = new THREE.MeshPhysicalMaterial({
      color: 0x7c3aed,
      roughness: 0.28,
      metalness: 0.62,
      clearcoat: 0.4,
    });

    const darkFrameMat = new THREE.MeshStandardMaterial({
      color: 0x162040,
      roughness: 0.36,
      metalness: 0.72,
    });

    const glowAccentMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.2,
    });

    const earGlowMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.1,
    });

    // Dynamic Face Screen CanvasTexture
    const faceCanvas = document.createElement("canvas");
    faceCanvas.width = 768;
    faceCanvas.height = 480;
    const faceCtx = faceCanvas.getContext("2d")!;
    drawFaceCanvas(faceCtx, faceCanvas.width, faceCanvas.height, {
      mood: moodRef.current,
      blink: 0,
      mouthOpen: 0.15,
      gazeX: 0,
      gazeY: 0,
      elapsed: 0,
    });
    const faceTexture = new THREE.CanvasTexture(faceCanvas);
    faceTexture.colorSpace = THREE.SRGBColorSpace;
    faceTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const faceScreenMat = new THREE.MeshPhysicalMaterial({
      map: faceTexture,
      emissive: 0xffffff,
      emissiveMap: faceTexture,
      emissiveIntensity: 0.85,
      roughness: 0.08,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });

    // Dynamic Chest Core CanvasTexture
    const chestCanvas = document.createElement("canvas");
    chestCanvas.width = 256;
    chestCanvas.height = 256;
    const chestCtx = chestCanvas.getContext("2d")!;
    drawChestCoreCanvas(chestCtx, 256, moodRef.current, 0);
    const chestTexture = new THREE.CanvasTexture(chestCanvas);
    chestTexture.colorSpace = THREE.SRGBColorSpace;
    const chestCoreMat = new THREE.MeshStandardMaterial({
      map: chestTexture,
      emissive: 0xffffff,
      emissiveMap: chestTexture,
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0.2,
    });

    // Root Robot Group
    const robotRoot = new THREE.Group();
    robotRoot.position.set(0, 0.18, 0);
    scene.add(robotRoot);

    // ===== HEAD ASSEMBLY =====
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.92, 0);
    robotRoot.add(headGroup);

    // Main sculpted ceramic helmet shell
    const headGeo = new RoundedBoxGeometry(2.14, 1.56, 1.48, 8, 0.56);
    const headMesh = new THREE.Mesh(headGeo, ceramicWhiteMat);
    headMesh.castShadow = !isSoftwareGl;
    headMesh.receiveShadow = !isSoftwareGl;
    headGroup.add(headMesh);

    // Subtle cobalt top crown visor ridge
    const crownGeo = new RoundedBoxGeometry(1.18, 0.14, 0.62, 4, 0.06);
    const crownMesh = new THREE.Mesh(crownGeo, cobaltTrimMat);
    crownMesh.position.set(0, 0.77, -0.04);
    headGroup.add(crownMesh);

    // Dark visor bezel frame recessed slightly at front
    const bezelGeo = new RoundedBoxGeometry(1.78, 1.14, 0.22, 6, 0.28);
    const bezelMesh = new THREE.Mesh(bezelGeo, darkFrameMat);
    bezelMesh.position.set(0, -0.01, 0.67);
    headGroup.add(bezelMesh);

    // Expressive face screen (rounded curved plate sitting cleanly in bezel)
    const screenShape = new THREE.Shape();
    const sw = 1.62;
    const sh = 0.98;
    const sr = 0.24;
    screenShape.moveTo(-sw / 2 + sr, -sh / 2);
    screenShape.lineTo(sw / 2 - sr, -sh / 2);
    screenShape.quadraticCurveTo(sw / 2, -sh / 2, sw / 2, -sh / 2 + sr);
    screenShape.lineTo(sw / 2, sh / 2 - sr);
    screenShape.quadraticCurveTo(sw / 2, sh / 2, sw / 2 - sr, sh / 2);
    screenShape.lineTo(-sw / 2 + sr, sh / 2);
    screenShape.quadraticCurveTo(-sw / 2, sh / 2, -sw / 2, sh / 2 - sr);
    screenShape.lineTo(-sw / 2, -sh / 2 + sr);
    screenShape.quadraticCurveTo(-sw / 2, -sh / 2, -sw / 2 + sr, -sh / 2);

    const screenGeo = new THREE.ShapeGeometry(screenShape, 12);
    // Normalize UVs 0..1 across shape width/height
    const uvAttr = screenGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = (uvAttr.getX(i) + sw / 2) / sw;
      const v = (uvAttr.getY(i) + sh / 2) / sh;
      uvAttr.setXY(i, u, v);
    }
    const screenMesh = new THREE.Mesh(screenGeo, faceScreenMat);
    screenMesh.position.set(0, -0.01, 0.785);
    headGroup.add(screenMesh);

    // Side Ear Pods (Left & Right)
    const earPodGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.22, 32);
    const earRingGeo = new THREE.TorusGeometry(0.3, 0.045, 16, 40);
    const earGlowRingGeo = new THREE.TorusGeometry(0.22, 0.032, 16, 36);

    const leftEarGroup = new THREE.Group();
    leftEarGroup.position.set(-1.1, -0.02, 0);
    leftEarGroup.rotation.z = Math.PI / 2;
    const leftPod = new THREE.Mesh(earPodGeo, cobaltTrimMat);
    const leftRing = new THREE.Mesh(earRingGeo, ceramicWhiteMat);
    leftRing.rotation.x = Math.PI / 2;
    leftRing.position.y = 0.06;
    const leftGlow = new THREE.Mesh(earGlowRingGeo, earGlowMat);
    leftGlow.rotation.x = Math.PI / 2;
    leftGlow.position.y = 0.115;
    leftEarGroup.add(leftPod, leftRing, leftGlow);
    headGroup.add(leftEarGroup);

    const rightEarGroup = new THREE.Group();
    rightEarGroup.position.set(1.1, -0.02, 0);
    rightEarGroup.rotation.z = -Math.PI / 2;
    const rightPod = new THREE.Mesh(earPodGeo, cobaltTrimMat);
    const rightRing = new THREE.Mesh(earRingGeo, ceramicWhiteMat);
    rightRing.rotation.x = Math.PI / 2;
    rightRing.position.y = 0.06;
    const rightGlow = new THREE.Mesh(earGlowRingGeo, earGlowMat);
    rightGlow.rotation.x = Math.PI / 2;
    rightGlow.position.y = 0.115;
    rightEarGroup.add(rightPod, rightRing, rightGlow);
    headGroup.add(rightEarGroup);

    // Curved Top Antenna with luminous orb tip
    const antennaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.78, -0.04),
      new THREE.Vector3(0.02, 1.04, -0.08),
      new THREE.Vector3(0, 1.24, -0.02),
    ]);
    const antennaGeo = new THREE.TubeGeometry(antennaCurve, 16, 0.042, 12, false);
    const antennaMesh = new THREE.Mesh(antennaGeo, violetAccentMat);
    headGroup.add(antennaMesh);

    const antennaTipGeo = new THREE.SphereGeometry(0.115, 24, 24);
    const antennaTip = new THREE.Mesh(antennaTipGeo, glowAccentMat);
    antennaTip.position.set(0, 1.27, -0.02);
    headGroup.add(antennaTip);

    // ===== NECK GIMBAL =====
    const neckGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.28, 28);
    const neckMesh = new THREE.Mesh(neckGeo, darkFrameMat);
    neckMesh.position.set(0, 0.08, 0);
    robotRoot.add(neckMesh);

    const collarGeo = new THREE.TorusGeometry(0.45, 0.065, 16, 40);
    const collarMesh = new THREE.Mesh(collarGeo, cobaltTrimMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.set(0, -0.04, 0.02);
    robotRoot.add(collarMesh);

    // ===== TORSO ASSEMBLY =====
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, -0.68, 0);
    robotRoot.add(torsoGroup);

    // Rounded friendly ceramic body
    const torsoProfile = [
      new THREE.Vector2(0.0, -0.66),
      new THREE.Vector2(0.44, -0.62),
      new THREE.Vector2(0.68, -0.34),
      new THREE.Vector2(0.79, 0.08),
      new THREE.Vector2(0.74, 0.42),
      new THREE.Vector2(0.56, 0.62),
      new THREE.Vector2(0.38, 0.66),
      new THREE.Vector2(0.0, 0.66),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoProfile, 40);
    const torsoMesh = new THREE.Mesh(torsoGeo, ceramicWhiteMat);
    torsoMesh.scale.set(1.06, 1.0, 0.86);
    torsoMesh.castShadow = !isSoftwareGl;
    torsoMesh.receiveShadow = !isSoftwareGl;
    torsoGroup.add(torsoMesh);

    // Subtle side waist trim arcs
    const beltGeo = new THREE.TorusGeometry(0.72, 0.042, 14, 48);
    const beltMesh = new THREE.Mesh(beltGeo, pearlInnerMat);
    beltMesh.rotation.x = Math.PI / 2;
    beltMesh.scale.set(1.04, 0.88, 1);
    beltMesh.position.set(0, -0.22, 0);
    torsoGroup.add(beltMesh);

    // Chest Emblem Core Ring
    const coreBezelGeo = new THREE.CylinderGeometry(0.28, 0.31, 0.09, 32);
    const coreBezel = new THREE.Mesh(coreBezelGeo, darkFrameMat);
    coreBezel.rotation.x = Math.PI / 2;
    coreBezel.position.set(0, 0.14, 0.635);
    torsoGroup.add(coreBezel);

    const coreScreenGeo = new THREE.CircleGeometry(0.23, 32);
    const coreScreen = new THREE.Mesh(coreScreenGeo, chestCoreMat);
    coreScreen.position.set(0, 0.14, 0.686);
    torsoGroup.add(coreScreen);

    // ===== FLOATING ARTICULATED ARMS =====
    const shoulderGeo = new THREE.SphereGeometry(0.2, 24, 24);
    const armGeo = new THREE.CapsuleGeometry(0.16, 0.42, 12, 20);
    const cuffGeo = new THREE.TorusGeometry(0.165, 0.032, 12, 28);

    const leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-1.05, -0.34, 0.04);
    const leftShoulder = new THREE.Mesh(shoulderGeo, cobaltTrimMat);
    const leftForearm = new THREE.Mesh(armGeo, ceramicWhiteMat);
    leftForearm.position.set(-0.06, -0.44, 0.02);
    leftForearm.castShadow = !isSoftwareGl;
    const leftCuff = new THREE.Mesh(cuffGeo, violetAccentMat);
    leftCuff.rotation.x = Math.PI / 2;
    leftCuff.position.set(-0.06, -0.58, 0.02);
    leftArmGroup.add(leftShoulder, leftForearm, leftCuff);
    robotRoot.add(leftArmGroup);

    const rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(1.05, -0.34, 0.04);
    const rightShoulder = new THREE.Mesh(shoulderGeo, cobaltTrimMat);
    const rightForearm = new THREE.Mesh(armGeo, ceramicWhiteMat);
    rightForearm.position.set(0.06, -0.44, 0.02);
    rightForearm.castShadow = !isSoftwareGl;
    const rightCuff = new THREE.Mesh(cuffGeo, violetAccentMat);
    rightCuff.rotation.x = Math.PI / 2;
    rightCuff.position.set(0.06, -0.58, 0.02);
    rightArmGroup.add(rightShoulder, rightForearm, rightCuff);
    robotRoot.add(rightArmGroup);

    // ===== HOVERING RING & ACOUSTIC LISTENING HALO =====
    const hoverRingGroup = new THREE.Group();
    hoverRingGroup.position.set(0, -1.52, 0);
    scene.add(hoverRingGroup);

    const innerHoverGeo = new THREE.TorusGeometry(0.68, 0.036, 14, 48);
    const innerHoverMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.3,
      transparent: true,
      opacity: 0.72,
      roughness: 0.2,
    });
    const innerHoverRing = new THREE.Mesh(innerHoverGeo, innerHoverMat);
    innerHoverRing.rotation.x = Math.PI / 2;
    hoverRingGroup.add(innerHoverRing);

    // Expanding sonar wave ring for listening state
    const sonarGeo = new THREE.RingGeometry(0.82, 0.94, 56);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRing.rotation.x = -Math.PI / 2;
    sonarRing.position.y = 0.02;
    hoverRingGroup.add(sonarRing);

    // Rotating thinking halo ring floating gently above AR-BOT's head
    const thinkHaloGeo = new THREE.TorusGeometry(1.15, 0.022, 12, 64, Math.PI * 1.45);
    const thinkHaloMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0,
    });
    const thinkHalo = new THREE.Mesh(thinkHaloGeo, thinkHaloMat);
    thinkHalo.rotation.x = Math.PI / 2.2;
    thinkHalo.position.set(0, 2.02, 0);
    robotRoot.add(thinkHalo);

    // Soft grounded contact shadow plane
    const shadowTex = createContactShadowTexture();
    const shadowPlaneGeo = new THREE.PlaneGeometry(3.4, 2.6);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, -1.68, 0);
    scene.add(shadowPlane);

    // Subtle orbiting ambient particles via InstancedMesh
    const moteCount = 24;
    const moteGeo = new THREE.OctahedronGeometry(0.048, 0);
    const moteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x60a5fa,
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.3,
    });
    const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    const moteData: Array<{
      radius: number;
      speed: number;
      angle: number;
      yBase: number;
      amp: number;
      scale: number;
    }> = [];
    for (let i = 0; i < moteCount; i++) {
      const tint = i % 3 === 0 ? 0x7c3aed : i % 3 === 1 ? 0x3b82f6 : 0x38bdf8;
      _tempColor.setHex(tint);
      motes.setColorAt(i, _tempColor);
      moteData.push({
        radius: 1.95 + Math.random() * 1.35,
        speed: (0.16 + Math.random() * 0.26) * (i % 2 === 0 ? 1 : -1),
        angle: (Math.PI * 2 * i) / moteCount + Math.random() * 0.4,
        yBase: -0.95 + Math.random() * 2.75,
        amp: 0.1 + Math.random() * 0.22,
        scale: 0.65 + Math.random() * 0.85,
      });
    }
    if (motes.instanceColor) motes.instanceColor.needsUpdate = true;
    motes.computeBoundingSphere();
    motes.frustumCulled = false;
    scene.add(motes);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer tracking & tap wave
    let targetPointerX = 0;
    let targetPointerY = 0;
    let pointerX = 0;
    let pointerY = 0;
    let waveTimer = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      targetPointerX = THREE.MathUtils.clamp(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -1,
        1
      );
      targetPointerY = THREE.MathUtils.clamp(
        -(((e.clientY - rect.top) / rect.height) * 2 - 1),
        -1,
        1
      );
    };

    const handlePointerLeave = () => {
      targetPointerX = 0;
      targetPointerY = 0;
    };

    const handleRobotClick = () => {
      waveTimer = 1.85;
      onTapRef.current?.();
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    container.addEventListener("pointerleave", handlePointerLeave);
    canvasEl.addEventListener("click", handleRobotClick);

    // ResizeObserver for crisp responsive sizing on phone, tablet, laptop
    const updateSize = () => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      // Gently pull back on narrow viewports so AR-BOT never clips horizontally
      const narrowOffset = w < 520 ? 1.55 : w < 820 ? 0.65 : 0;
      const tallOffset = h < 340 ? 1.2 : 0;
      camera.position.z = 7.2 + narrowOffset + tallOffset;
      camera.position.y = w < 520 ? 0.35 : 0.42;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);
    updateSize();

    // Animation loop state
    let disposed = false;
    let frameId = 0;
    const clock = new THREE.Clock();
    let elapsed = 0;
    let nextBlinkIn = 2.6 + Math.random() * 2.4;
    let blinkProgress = -1; // -1 means not blinking
    let doubleBlinkPending = false;
    let smoothMouth = 0.15;
    let lastCanvasDraw = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.08);
      elapsed += delta;

      const activeMood: RobotMood = waveTimer > 0 && moodRef.current === "idle" ? "smile" : moodRef.current;
      const palette = MOOD_COLORS[activeMood];

      if (waveTimer > 0) waveTimer = Math.max(0, waveTimer - delta);

      // Smooth pointer tracking
      pointerX = THREE.MathUtils.damp(pointerX, targetPointerX, 5.5, delta);
      pointerY = THREE.MathUtils.damp(pointerY, targetPointerY, 5.5, delta);

      // Natural blinking timer
      let blinkAmount = 0;
      if (blinkProgress >= 0) {
        blinkProgress += delta * 6.8;
        if (blinkProgress >= 1) {
          blinkProgress = -1;
          if (doubleBlinkPending) {
            doubleBlinkPending = false;
            nextBlinkIn = 0.16;
          } else {
            nextBlinkIn = 2.8 + Math.random() * 3.1;
            doubleBlinkPending = Math.random() < 0.22;
          }
        } else {
          blinkAmount = Math.sin(blinkProgress * Math.PI);
        }
      } else {
        nextBlinkIn -= delta;
        if (nextBlinkIn <= 0) {
          blinkProgress = 0;
        }
      }

      // Smooth speech mouth pulse decay
      speechPulseRef.current = THREE.MathUtils.damp(
        speechPulseRef.current,
        0,
        7.5,
        delta
      );
      const syllableWave =
        activeMood === "speaking"
          ? 0.28 +
            0.38 * Math.abs(Math.sin(elapsed * 9.5)) +
            0.34 * speechPulseRef.current
          : 0.1;
      smoothMouth = THREE.MathUtils.damp(smoothMouth, syllableWave, 14, delta);

      // Update dynamic face & chest canvases (~30fps on GPU, every frame on paced software GL)
      if (isSoftwareGl || elapsed - lastCanvasDraw >= 0.032) {
        lastCanvasDraw = elapsed;
        drawFaceCanvas(faceCtx, faceCanvas.width, faceCanvas.height, {
          mood: activeMood,
          blink: blinkAmount,
          mouthOpen: smoothMouth,
          gazeX: pointerX,
          gazeY: pointerY,
          elapsed,
        });
        faceTexture.needsUpdate = true;

        drawChestCoreCanvas(chestCtx, 256, activeMood, elapsed);
        chestTexture.needsUpdate = true;
      }

      // Smooth accent color shifts
      _tempColor.setHex(palette.accentHex);
      glowAccentMat.color.lerp(_tempColor, 1 - Math.exp(-5 * delta));
      glowAccentMat.emissive.lerp(_tempColor, 1 - Math.exp(-5 * delta));
      earGlowMat.color.lerp(_tempColor, 1 - Math.exp(-6 * delta));
      earGlowMat.emissive.lerp(_tempColor, 1 - Math.exp(-6 * delta));
      innerHoverMat.color.lerp(_tempColor, 1 - Math.exp(-5 * delta));
      innerHoverMat.emissive.lerp(_tempColor, 1 - Math.exp(-5 * delta));
      auraLight.color.lerp(_tempColor, 1 - Math.exp(-5 * delta));

      _tempColor.setHex(palette.rimHex);
      rimLight.color.lerp(_tempColor, 1 - Math.exp(-4 * delta));

      // Glow intensity reactions
      const listeningPulse =
        activeMood === "listening" ? 1.0 + Math.sin(elapsed * 6.5) * 0.55 : 0;
      earGlowMat.emissiveIntensity =
        activeMood === "listening" ? 2.4 + listeningPulse : 1.15;
      glowAccentMat.emissiveIntensity =
        activeMood === "thinking"
          ? 2.2 + Math.sin(elapsed * 7) * 0.65
          : activeMood === "listening"
          ? 2.4 + listeningPulse * 0.5
          : 1.5;
      auraLight.intensity =
        activeMood === "listening"
          ? 2.3 + listeningPulse * 0.7
          : activeMood === "thinking"
          ? 1.85
          : activeMood === "speaking"
          ? 1.55 + smoothMouth * 0.6
          : 1.0;

      // Body hover & breathing motion
      const hoverAmp =
        activeMood === "smile" ? 0.14 : activeMood === "listening" ? 0.08 : 0.1;
      const hoverSpeed = activeMood === "smile" ? 2.8 : 1.7;
      const baseY = 0.18 + Math.sin(elapsed * hoverSpeed) * hoverAmp;
      robotRoot.position.y = THREE.MathUtils.damp(
        robotRoot.position.y,
        baseY,
        8,
        delta
      );

      // Gentle torso sway
      const targetBodyYRot = pointerX * 0.12 + Math.sin(elapsed * 0.8) * 0.03;
      robotRoot.rotation.y = THREE.MathUtils.damp(
        robotRoot.rotation.y,
        targetBodyYRot,
        4.5,
        delta
      );

      // Expressive head movement by mood
      let targetHeadRotX = -pointerY * 0.14;
      let targetHeadRotY = pointerX * 0.28;
      let targetHeadRotZ = 0;

      if (activeMood === "thinking") {
        targetHeadRotX += -0.06 + Math.sin(elapsed * 1.4) * 0.03;
        targetHeadRotY += 0.12 + Math.sin(elapsed * 1.1) * 0.08;
        targetHeadRotZ = 0.12 + Math.sin(elapsed * 1.3) * 0.03;
      } else if (activeMood === "listening") {
        targetHeadRotX += 0.07; // Attentive forward lean
        targetHeadRotZ = Math.sin(elapsed * 2.1) * 0.035;
      } else if (activeMood === "speaking") {
        targetHeadRotX += Math.sin(elapsed * 6.5) * 0.045 * smoothMouth;
        targetHeadRotY += Math.sin(elapsed * 2.4) * 0.07;
        targetHeadRotZ = Math.sin(elapsed * 3.1) * 0.04;
      } else if (activeMood === "smile") {
        targetHeadRotZ = Math.sin(elapsed * 3.4) * 0.06;
      } else if (activeMood === "error") {
        targetHeadRotZ = -0.14;
        targetHeadRotX = 0.05;
      } else {
        targetHeadRotZ = Math.sin(elapsed * 1.15) * 0.028;
      }

      headGroup.rotation.x = THREE.MathUtils.damp(
        headGroup.rotation.x,
        targetHeadRotX,
        6,
        delta
      );
      headGroup.rotation.y = THREE.MathUtils.damp(
        headGroup.rotation.y,
        targetHeadRotY,
        6,
        delta
      );
      headGroup.rotation.z = THREE.MathUtils.damp(
        headGroup.rotation.z,
        targetHeadRotZ,
        6,
        delta
      );

      // Expressive arms
      let targetLeftArmZ = -0.14 + Math.sin(elapsed * 1.7) * 0.05;
      let targetRightArmZ = 0.14 - Math.sin(elapsed * 1.7) * 0.05;
      let targetLeftArmX = Math.sin(elapsed * 1.4) * 0.05;
      let targetRightArmX = -Math.sin(elapsed * 1.4) * 0.05;

      if (waveTimer > 0) {
        // Cheerful right-hand wave!
        targetRightArmZ = 2.15 + Math.sin(elapsed * 13) * 0.25;
        targetRightArmX = -0.25;
      } else if (activeMood === "speaking") {
        targetLeftArmZ = -0.28 - Math.sin(elapsed * 4.5) * 0.16 * smoothMouth;
        targetRightArmZ = 0.28 + Math.sin(elapsed * 4.5 + 1.1) * 0.18 * smoothMouth;
        targetLeftArmX = -0.22 - Math.sin(elapsed * 3.8) * 0.12;
        targetRightArmX = -0.25 - Math.cos(elapsed * 4.2) * 0.14;
      } else if (activeMood === "listening") {
        targetLeftArmZ = -0.22;
        targetRightArmZ = 0.22;
        targetLeftArmX = -0.18;
        targetRightArmX = -0.18;
      } else if (activeMood === "thinking") {
        targetRightArmZ = 0.42;
        targetRightArmX = -0.58 + Math.sin(elapsed * 2.1) * 0.06;
      }

      leftArmGroup.rotation.z = THREE.MathUtils.damp(
        leftArmGroup.rotation.z,
        targetLeftArmZ,
        7,
        delta
      );
      rightArmGroup.rotation.z = THREE.MathUtils.damp(
        rightArmGroup.rotation.z,
        targetRightArmZ,
        7,
        delta
      );
      leftArmGroup.rotation.x = THREE.MathUtils.damp(
        leftArmGroup.rotation.x,
        targetLeftArmX,
        7,
        delta
      );
      rightArmGroup.rotation.x = THREE.MathUtils.damp(
        rightArmGroup.rotation.x,
        targetRightArmX,
        7,
        delta
      );

      // Antenna tip soft bounce
      antennaTip.scale.setScalar(
        1 +
          (activeMood === "listening"
            ? Math.sin(elapsed * 7) * 0.14
            : Math.sin(elapsed * 2.6) * 0.04)
      );

      // Acoustic sonar wave ring when listening
      if (activeMood === "listening") {
        const wave = (elapsed * 0.95) % 1;
        const scale = 0.9 + wave * 1.45;
        sonarRing.scale.setScalar(scale);
        sonarMat.opacity = (1 - wave) * 0.52;
      } else {
        sonarMat.opacity = THREE.MathUtils.damp(sonarMat.opacity, 0, 8, delta);
      }

      // Rotating thinking halo above head
      const targetThinkOpacity = activeMood === "thinking" ? 0.72 : 0;
      thinkHaloMat.opacity = THREE.MathUtils.damp(
        thinkHaloMat.opacity,
        targetThinkOpacity,
        6,
        delta
      );
      thinkHalo.rotation.z += delta * (activeMood === "thinking" ? 2.4 : 0.4);

      // Contact shadow scales gently inverse to hover height
      const shadowScale = 1 - (robotRoot.position.y - 0.18) * 0.4;
      shadowPlane.scale.setScalar(shadowScale);

      // Animate orbiting motes (zero GC)
      for (let i = 0; i < moteCount; i++) {
        const m = moteData[i];
        const ang = m.angle + elapsed * m.speed * (activeMood === "thinking" ? 2.0 : 1);
        _tempPos.set(
          Math.cos(ang) * m.radius,
          m.yBase + Math.sin(elapsed * 1.5 + i) * m.amp,
          Math.sin(ang) * m.radius * 0.7 - 0.4
        );
        _tempEuler.set(elapsed * 0.8 + i, elapsed * 1.1 + i, 0);
        _tempQuat.setFromEuler(_tempEuler);
        const s =
          m.scale * (activeMood === "listening" ? 1.15 : 1) *
          (0.85 + Math.sin(elapsed * 2.5 + i) * 0.15);
        _tempScale.set(s, s, s);
        _tempMatrix.compose(_tempPos, _tempQuat, _tempScale);
        motes.setMatrixAt(i, _tempMatrix);
      }
      motes.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerleave", handlePointerLeave);
      canvasEl.removeEventListener("click", handleRobotClick);
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);
      canvasEl.removeEventListener("webglcontextrestored", handleContextRestored);

      // Dispose all geometries, materials, and textures
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
      faceTexture.dispose();
      chestTexture.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, [speechPulseRef]);

  const activeInfo = MOOD_COLORS[mood];

  if (webglFallback) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center select-none ${className}`}
        onClick={onRobotTap}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") onRobotTap?.();
        }}
      >
        <div className="relative flex items-center justify-center w-48 h-48 rounded-[3rem] bg-white border border-blue-100 shadow-[0_24px_60px_rgba(37,99,235,0.16)]">
          <div className="w-36 h-24 rounded-3xl bg-[#0B1533] flex flex-col items-center justify-center gap-3 shadow-inner">
            <div className="flex items-center gap-7">
              <div
                className="w-6 h-8 rounded-full"
                style={{ backgroundColor: activeInfo.primary }}
              />
              <div
                className="w-6 h-8 rounded-full"
                style={{ backgroundColor: activeInfo.primary }}
              />
            </div>
            <div
              className="w-10 h-2 rounded-full"
              style={{ backgroundColor: activeInfo.secondary }}
            />
          </div>
        </div>
        <span className="mt-4 text-xs font-medium text-slate-500">
          {activeInfo.label}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full ${className}`}>
      <div ref={mountRef} className="w-full h-full" />
    </div>
  );
}
