// Silhouette humaine holographique en 3D (filaire), qui tourne lentement. Construite à partir de formes simples.
import { useEffect, useRef } from 'react';
import { useTheme } from '@/lib/theme';
import * as THREE from 'three';

type Part = { geo: THREE.BufferGeometry; pos: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] };

function bodyParts(): Part[] {
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const parts: Part[] = [
    { geo: new THREE.SphereGeometry(0.105, 14, 10), pos: [0, 1.66, 0], scale: [0.9, 1.08, 1] },
    { geo: cap(0.045, 0.07), pos: [0, 1.52, 0] },
    { geo: cap(0.165, 0.3), pos: [0, 1.25, 0], scale: [1.2, 1, 0.62] },
    { geo: cap(0.15, 0.08), pos: [0, 0.97, 0], scale: [1.05, 1, 0.7] },
  ];
  for (const s of [-1, 1]) {
    parts.push(
      { geo: new THREE.SphereGeometry(0.065, 10, 8), pos: [s * 0.235, 1.43, 0] },
      { geo: cap(0.048, 0.24), pos: [s * 0.265, 1.25, 0], rot: [0, 0, s * 0.12] },
      { geo: cap(0.04, 0.24), pos: [s * 0.3, 0.98, 0.02], rot: [0, 0, s * 0.06] },
      { geo: new THREE.SphereGeometry(0.045, 8, 6), pos: [s * 0.315, 0.8, 0.03], scale: [0.7, 1.2, 1] },
      { geo: cap(0.075, 0.34), pos: [s * 0.1, 0.66, 0], rot: [0, 0, s * -0.03] },
      { geo: cap(0.055, 0.34), pos: [s * 0.11, 0.27, 0] },
      { geo: new THREE.BoxGeometry(0.085, 0.05, 0.2, 2, 1, 3), pos: [s * 0.11, 0.035, 0.05] },
    );
  }
  return parts;
}

export default function Body3D({ color, height = 360 }: { color?: string; height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  const light = theme === 'light';
  const hue = color ?? (light ? '#0b7fc0' : '#5fd4ff');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 1.05, 3.9);
    camera.lookAt(0, 0.9, 0);

    const col = new THREE.Color(hue);
    // sur fond clair, l'addition de lumière ne se voit pas : mélange normal
    const blend = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    const body = new THREE.Group();
    const disposables: { dispose(): void }[] = [];
    const wireMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: light ? 0.16 : 0.32, blending: blend, depthWrite: false });
    const fillMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: light ? 0.02 : 0.06, blending: blend, depthWrite: false, side: THREE.DoubleSide });
    const dotMat = new THREE.PointsMaterial({ color: col, size: 0.012, transparent: true, opacity: light ? 0.4 : 0.9, blending: blend, depthWrite: false });
    disposables.push(wireMat, fillMat, dotMat);

    for (const p of bodyParts()) {
      const g = p.geo;
      const wire = new THREE.WireframeGeometry(g);
      const holder = new THREE.Group();
      holder.add(new THREE.LineSegments(wire, wireMat), new THREE.Mesh(g, fillMat), new THREE.Points(g, dotMat));
      holder.position.set(...p.pos);
      if (p.rot) holder.rotation.set(...p.rot);
      if (p.scale) holder.scale.set(...p.scale);
      body.add(holder);
      disposables.push(g, wire);
    }
    scene.add(body);

    // socle : anneaux concentriques et graduations
    const base = new THREE.Group();
    for (const [r, o] of [[0.45, 0.5], [0.62, 0.3], [0.8, 0.15]] as const) {
      const ring = new THREE.RingGeometry(r, r + 0.006, 96);
      const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: o, side: THREE.DoubleSide, blending: blend, depthWrite: false });
      const mesh = new THREE.Mesh(ring, m);
      mesh.rotation.x = -Math.PI / 2;
      base.add(mesh);
      disposables.push(ring, m);
    }
    const tickPts: number[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, r1 = 0.66, r2 = i % 6 === 0 ? 0.76 : 0.7;
      tickPts.push(Math.cos(a) * r1, 0, Math.sin(a) * r1, Math.cos(a) * r2, 0, Math.sin(a) * r2);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
    const tickMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: blend });
    base.add(new THREE.LineSegments(tickGeo, tickMat));
    disposables.push(tickGeo, tickMat);
    base.position.y = 0.005;
    scene.add(base);

    // anneau de balayage qui monte et descend
    const scanGeo = new THREE.RingGeometry(0.0, 0.42, 64);
    const scanMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.08, side: THREE.DoubleSide, blending: blend, depthWrite: false });
    const scan = new THREE.Mesh(scanGeo, scanMat);
    scan.rotation.x = -Math.PI / 2;
    const scanEdgeGeo = new THREE.RingGeometry(0.41, 0.42, 64);
    const scanEdgeMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: blend, depthWrite: false });
    scan.add(new THREE.Mesh(scanEdgeGeo, scanEdgeMat));
    scene.add(scan);
    disposables.push(scanGeo, scanMat, scanEdgeGeo, scanEdgeMat);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      const t = (performance.now() - t0) / 1000;
      if (!reduced) {
        body.rotation.y = t * 0.35;
        base.rotation.y = -t * 0.15;
        const k = (Math.sin(t * 0.9) + 1) / 2;
        scan.position.y = 0.05 + k * 1.68;
        scan.scale.setScalar(0.7 + 0.4 * Math.sin(Math.PI * Math.min(1, scan.position.y / 1.75)));
      } else {
        body.rotation.y = 0.5;
        scan.visible = false;
      }
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [hue, light]);

  return <div ref={host} style={{ height }} className="w-full" aria-hidden />;
}
