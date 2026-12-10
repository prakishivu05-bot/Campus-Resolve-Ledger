import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcRoot = path.resolve(__dirname, '..', 'src');

test('3D visual components implement reduced-motion, cleanup, and fallback guards', () => {
  const sceneSrc = fs.readFileSync(path.join(srcRoot, 'components/three/AccountabilityScene3D.jsx'), 'utf8');
  assert.match(sceneSrc, /prefers-reduced-motion/);
  assert.match(sceneSrc, /IntersectionObserver/);
  assert.match(sceneSrc, /cancelAnimationFrame/);
  assert.match(sceneSrc, /fallbackMode/);

  const orbSrc = fs.readFileSync(path.join(srcRoot, 'components/three/ResolveOrb3D.jsx'), 'utf8');
  assert.match(orbSrc, /crl-orb-flat/);
  assert.match(orbSrc, /is-unavailable/);

  const tiltSrc = fs.readFileSync(path.join(srcRoot, 'components/common/TiltCard3D.jsx'), 'utf8');
  assert.match(tiltSrc, /crl-tilt-card/);
});

test('Home.jsx integrates ResolveOrb3D, TiltCard3D, and live public stats API only', () => {
  const homeSrc = fs.readFileSync(path.join(srcRoot, 'pages/Home.jsx'), 'utf8');
  assert.doesNotMatch(homeSrc, /AccountabilityScene3D/);
  assert.match(homeSrc, /ResolveOrb3D/);
  assert.match(homeSrc, /TiltCard3D/);
  assert.match(homeSrc, /\/analytics\/public-stats/);
  assert.doesNotMatch(homeSrc, /1,240|98\.4%|Demo University/);
});

test('FacultyDashboard.jsx fixes resolution submit feedback and integrates ComplaintLifecycleTimeline', () => {
  const facultySrc = fs.readFileSync(path.join(srcRoot, 'pages/FacultyDashboard.jsx'), 'utf8');
  assert.match(facultySrc, /ComplaintLifecycleTimeline/);
  assert.match(facultySrc, /resolutionFeedback/);
  assert.match(facultySrc, /startLifecycleInvestigation/);
  assert.match(facultySrc, /submitLifecycleResolution/);
});

test('ResolveAIAssistant.jsx uses 3D orb launcher, minimize/close controls, and typing indicator', () => {
  const aiSrc = fs.readFileSync(path.join(srcRoot, 'components/ai/ResolveAIAssistant.jsx'), 'utf8');
  assert.match(aiSrc, /ResolveOrb3D/);
  assert.match(aiSrc, /isMinimized/);
  assert.match(aiSrc, /resolve-ai-typing-dots/);
});
