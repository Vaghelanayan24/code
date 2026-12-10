(() => {
  const canvas = document.getElementById("creatureCanvas");
  const ctx = canvas.getContext("2d");

  const hintBadge = document.getElementById("hintBadge");
  const toggleControlsBtn = document.getElementById("toggleControlsBtn");
  const controlsPanel = document.getElementById("controlsPanel");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const glowSlider = document.getElementById("glowSlider");
  const glowVal = document.getElementById("glowVal");
  const idleToggle = document.getElementById("idleToggle");
  const resetBtn = document.getElementById("resetBtn");

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const settings = {
    speedMultiplier: 1.0,
    glowMultiplier: 1.0,
    autoRoam: false,
  };

  // Pointer / cursor state
  const pointer = {
    x: width * 0.62,
    y: height * 0.56,
    hasMoved: false,
    lastMoveTime: performance.now(),
  };

  // Subtle ambient dust particles in the background
  const dustParticles = [];
  const DUST_COUNT = 45;

  function initDust() {
    dustParticles.length = 0;
    for (let i = 0; i < DUST_COUNT; i++) {
      dustParticles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.1 + 0.3,
        alpha: Math.random() * 0.25 + 0.05,
        vx: (Math.random() - 0.5) * 0.12,
        vy: (Math.random() - 0.5) * 0.12,
      });
    }
  }

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initDust();
  }

  // Creature anatomy configuration (matching reference skeletal centipede structure)
  const SEGMENT_COUNT = 58;
  const SEGMENT_LENGTH = 8.8;
  const LEG_SEGMENTS = [9, 13, 17, 21, 25, 29, 33]; // 7 pairs from front shoulder to lower torso

  // Compute rib width profile: thin segmented snout (0..7) -> rounded shoulder (8..11) -> torso -> tapering tail
  function getRibRadius(i) {
    if (i <= 7) {
      // Thin segmented snout / proboscis with tiny cross-vertebrae
      return 2.6 + (i / 7) * 1.8;
    }
    if (i <= 11) {
      // Rounded shoulder / collar expansion
      const t = (i - 7) / 4;
      return 4.4 + Math.sin((t * Math.PI) / 2) * 19.6;
    }
    if (i <= 33) {
      // Main ribcage torso
      const t = (i - 11) / 22;
      return 24 - t * 4.5;
    }
    // Long smoothly tapering tail
    const t = (i - 33) / (SEGMENT_COUNT - 1 - 33);
    return Math.max(2.6, 19.5 * Math.pow(1 - t, 1.15));
  }

  function getLegLength(segIdx) {
    // Slightly longer legs in the middle, slightly shorter at front/back
    const centerDist = Math.abs(segIdx - 19) / 14;
    const base = 52 - centerDist * 10;
    return {
      femur: base * 0.54,
      tibia: base * 0.56,
      restDist: base * 0.88,
    };
  }

  const spine = [];
  const legs = [];

  function initCreature() {
    spine.length = 0;
    legs.length = 0;

    // Place initial creature in an elegant S/C curve in the center (like the reference)
    const cx = width * 0.5;
    const cy = height * 0.48;

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const t = i / (SEGMENT_COUNT - 1);
      const angle = -0.3 + t * 2.55;
      const radius = 135 + Math.sin(t * Math.PI) * 35;
      const x = cx + Math.cos(angle) * radius * 0.9 - (t - 0.3) * 140;
      const y = cy + Math.sin(angle) * radius * 0.72;

      spine.push({
        x,
        y,
        angle: angle + Math.PI / 2,
        radius: getRibRadius(i),
      });
    }

    // Re-enforce exact segment distances from head backward
    for (let i = 1; i < spine.length; i++) {
      const prev = spine[i - 1];
      const curr = spine[i];
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const ang = Math.atan2(dy, dx);
      curr.x = prev.x + Math.cos(ang) * SEGMENT_LENGTH;
      curr.y = prev.y + Math.sin(ang) * SEGMENT_LENGTH;
      curr.angle = ang + Math.PI;
    }

    // Initialize 7 pairs of IK legs
    LEG_SEGMENTS.forEach((segIdx, pairIndex) => {
      const { femur, tibia, restDist } = getLegLength(segIdx);
      const seg = spine[segIdx];

      [-1, 1].forEach((side) => {
        const normalAngle = seg.angle + (side * Math.PI) / 2;
        const hipX = seg.x + Math.cos(normalAngle) * (seg.radius * 0.65);
        const hipY = seg.y + Math.sin(normalAngle) * (seg.radius * 0.65);

        // Slight alternating forward/backward stance
        const stanceBias = ((pairIndex + (side > 0 ? 0 : 1)) % 2 === 0 ? 0.16 : -0.14) * side;
        const footAngle = normalAngle + stanceBias;
        const footX = hipX + Math.cos(footAngle) * restDist;
        const footY = hipY + Math.sin(footAngle) * restDist;

        legs.push({
          segIdx,
          pairIndex,
          side,
          femur,
          tibia,
          restDist,
          hipX,
          hipY,
          footX,
          footY,
          startX: footX,
          startY: footY,
          targetX: footX,
          targetY: footY,
          stepping: false,
          stepProgress: 1,
          stepHeight: 0,
        });
      });
    });

    pointer.x = spine[0].x + Math.cos(spine[0].angle) * 45;
    pointer.y = spine[0].y + Math.sin(spine[0].angle) * 45;
  }

  // Shortest signed angle difference
  function angleDiff(target, current) {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  // 2-bone analytical Inverse Kinematics solver
  function solveTwoBoneIK(hipX, hipY, footX, footY, len1, len2, bendDir) {
    const dx = footX - hipX;
    const dy = footY - hipY;
    let dist = Math.hypot(dx, dy);

    const maxReach = (len1 + len2) * 0.985;
    const minReach = Math.abs(len1 - len2) + 2;
    dist = Math.max(minReach, Math.min(maxReach, dist));

    const baseAngle = Math.atan2(dy, dx);
    const cosA = (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist);
    const clampedCos = Math.max(-1, Math.min(1, cosA));
    const offsetAngle = Math.acos(clampedCos);

    const kneeAngle = baseAngle + bendDir * offsetAngle;
    const kneeX = hipX + Math.cos(kneeAngle) * len1;
    const kneeY = hipY + Math.sin(kneeAngle) * len1;

    // Clamp actual foot tip if stretched beyond maxReach
    const clampedFootX = hipX + (dx / (Math.hypot(dx, dy) || 1)) * dist;
    const clampedFootY = hipY + (dy / (Math.hypot(dx, dy) || 1)) * dist;

    return { kneeX, kneeY, endX: clampedFootX, endY: clampedFootY };
  }

  let headSpeed = 0;

  function updateCreature(dt, now) {
    const head = spine[0];

    // Optional gentle idle roaming if toggled on and cursor hasn't moved recently
    let targetX = pointer.x;
    let targetY = pointer.y;

    if (settings.autoRoam && now - pointer.lastMoveTime > 2200) {
      const t = now * 0.00075;
      targetX = width * 0.5 + Math.cos(t) * (width * 0.28);
      targetY = height * 0.5 + Math.sin(t * 1.4) * (height * 0.24);
    }

    const dx = targetX - head.x;
    const dy = targetY - head.y;
    const distToTarget = Math.hypot(dx, dy);

    // Smooth steering and velocity toward cursor
    if (distToTarget > 6) {
      const desiredAngle = Math.atan2(dy, dx);
      const turnRate = Math.min(1, dt * 8.5 * settings.speedMultiplier);
      head.angle += angleDiff(desiredAngle, head.angle) * turnRate;

      const maxSpeed = Math.min(340, distToTarget * 3.4) * settings.speedMultiplier;
      headSpeed += (maxSpeed - headSpeed) * Math.min(1, dt * 9);
    } else {
      headSpeed *= Math.pow(0.08, dt);
    }

    if (headSpeed > 0.5) {
      // Subtle sinusoidal slither while moving
      const slither = Math.sin(now * 0.009) * 0.08 * Math.min(1, headSpeed / 120);
      const moveAngle = head.angle + slither;
      head.x += Math.cos(moveAngle) * headSpeed * dt;
      head.y += Math.sin(moveAngle) * headSpeed * dt;
    }

    // Distance + angular stiffness constraint along spine
    for (let i = 1; i < spine.length; i++) {
      const prev = spine[i - 1];
      const curr = spine[i];

      const vx = curr.x - prev.x;
      const vy = curr.y - prev.y;
      let segAngle = Math.atan2(vy, vx);

      // Softly limit sharp kinking between consecutive vertebrae
      const prevBackwardAngle = prev.angle + Math.PI;
      const diff = angleDiff(segAngle, prevBackwardAngle);
      const maxBend = 0.24;
      if (Math.abs(diff) > maxBend) {
        segAngle = prevBackwardAngle + Math.sign(diff) * maxBend;
      }

      curr.x = prev.x + Math.cos(segAngle) * SEGMENT_LENGTH;
      curr.y = prev.y + Math.sin(segAngle) * SEGMENT_LENGTH;
      curr.angle = segAngle + Math.PI;
    }

    // Update leg hips, ideal targets, and alternating gait stepping
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const seg = spine[leg.segIdx];
      const normalAngle = seg.angle + (leg.side * Math.PI) / 2;

      leg.hipX = seg.x + Math.cos(normalAngle) * (seg.radius * 0.62);
      leg.hipY = seg.y + Math.sin(normalAngle) * (seg.radius * 0.62);

      // Ideal rest foot position slightly ahead in direction of motion
      const forwardLead = Math.min(18, headSpeed * 0.08);
      const stanceBias = leg.side * 0.12;
      const idealAngle = normalAngle + stanceBias;
      const idealX =
        leg.hipX +
        Math.cos(idealAngle) * leg.restDist +
        Math.cos(seg.angle) * forwardLead;
      const idealY =
        leg.hipY +
        Math.sin(idealAngle) * leg.restDist +
        Math.sin(seg.angle) * forwardLead;

      if (leg.stepping) {
        leg.stepProgress += dt * (7.5 + headSpeed * 0.025) * settings.speedMultiplier;
        if (leg.stepProgress >= 1) {
          leg.stepProgress = 1;
          leg.stepping = false;
          leg.footX = leg.targetX;
          leg.footY = leg.targetY;
        } else {
          // Smoothstep interpolation
          const t = leg.stepProgress;
          const ease = t * t * (3 - 2 * t);
          leg.footX = leg.startX + (leg.targetX - leg.startX) * ease;
          leg.footY = leg.startY + (leg.targetY - leg.startY) * ease;
        }
      } else {
        const distFromIdeal = Math.hypot(leg.footX - idealX, leg.footY - idealY);
        const stepThreshold = 26;

        if (distFromIdeal > stepThreshold) {
          // Check opposite leg on same segment isn't mid-step (alternating gait)
          const oppositeLeg = legs.find(
            (other) => other.pairIndex === leg.pairIndex && other.side !== leg.side
          );
          const canStep = !oppositeLeg || !oppositeLeg.stepping || oppositeLeg.stepProgress > 0.55;

          if (canStep) {
            leg.stepping = true;
            leg.stepProgress = 0;
            leg.startX = leg.footX;
            leg.startY = leg.footY;
            leg.targetX = idealX + Math.cos(seg.angle) * (forwardLead * 0.6);
            leg.targetY = idealY + Math.sin(seg.angle) * (forwardLead * 0.6);
          }
        }
      }
    }
  }

  function updateDust() {
    for (let i = 0; i < dustParticles.length; i++) {
      const p = dustParticles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < 0) p.x = width;
      if (p.x > width) p.x = 0;
      if (p.y < 0) p.y = height;
      if (p.y > height) p.y = 0;
    }
  }

  function drawCreature() {
    const glow = settings.glowMultiplier;

    // 1. Background faint dust specks
    for (let i = 0; i < dustParticles.length; i++) {
      const p = dustParticles[i];
      ctx.fillStyle = `rgba(220, 225, 235, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 2. Draw jointed legs + glowing fan footpads
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const seg = spine[leg.segIdx];
      const bendDir = -leg.side; // Knees bend naturally outward/backward

      const ik = solveTwoBoneIK(
        leg.hipX,
        leg.hipY,
        leg.footX,
        leg.footY,
        leg.femur,
        leg.tibia,
        bendDir
      );

      // Leg bones
      ctx.shadowColor = `rgba(255, 255, 255, ${0.4 * glow})`;
      ctx.shadowBlur = 6 * glow;
      ctx.strokeStyle = leg.stepping
        ? "rgba(255, 255, 255, 0.92)"
        : "rgba(215, 220, 230, 0.72)";
      ctx.lineWidth = 1.35;

      ctx.beginPath();
      ctx.moveTo(leg.hipX, leg.hipY);
      ctx.lineTo(ik.kneeX, ik.kneeY);
      ctx.lineTo(ik.endX, ik.endY);
      ctx.stroke();

      // Hip & knee joint dots
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(leg.hipX, leg.hipY, 1.8, 0, Math.PI * 2);
      ctx.arc(ik.kneeX, ik.kneeY, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Fan / triangular glowing footpad at the tip (matching the reference image)
      const footAngle = Math.atan2(ik.endY - ik.kneeY, ik.endX - ik.kneeX);
      const fanRadius = 7.5;
      const spread = 0.55;

      ctx.save();
      ctx.translate(ik.endX, ik.endY);
      ctx.rotate(footAngle);

      const grad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, fanRadius * 1.3);
      grad.addColorStop(0, `rgba(255, 255, 255, ${0.75 * Math.max(0.5, glow)})`);
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, fanRadius * 1.25, -spread, spread);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(-spread) * fanRadius, Math.sin(-spread) * fanRadius);
      ctx.moveTo(0, 0);
      ctx.lineTo(fanRadius, 0);
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(spread) * fanRadius, Math.sin(spread) * fanRadius);
      ctx.arc(0, 0, fanRadius, -spread, spread);
      ctx.stroke();

      ctx.restore();
    }

    // 3. Draw curved ribcage arcs along every vertebra
    ctx.shadowColor = `rgba(255, 255, 255, ${0.45 * glow})`;
    ctx.shadowBlur = 7 * glow;

    for (let i = spine.length - 1; i >= 0; i--) {
      const seg = spine[i];
      const normal = seg.angle + Math.PI / 2;
      const r = seg.radius;

      // Rib endpoints
      const lx = seg.x + Math.cos(normal) * r;
      const ly = seg.y + Math.sin(normal) * r;
      const rx = seg.x - Math.cos(normal) * r;
      const ry = seg.y - Math.sin(normal) * r;

      // Control point curves the rib backward for a skeletal ribcage / chevron tail look
      const curveBack = i <= 7 ? r * 0.55 : Math.min(13, r * 0.48);
      const ctrlX = seg.x - Math.cos(seg.angle) * curveBack;
      const ctrlY = seg.y - Math.sin(seg.angle) * curveBack;

      const t = i / (spine.length - 1);
      const alpha = 0.84 - t * 0.18;

      ctx.strokeStyle = `rgba(235, 240, 248, ${alpha})`;
      ctx.lineWidth = i <= 7 ? 1.0 : i <= 33 ? 1.3 : 1.05;

      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(ctrlX, ctrlY, rx, ry);
      ctx.stroke();
    }

    // 4. Draw central spinal column line connecting all vertebrae
    ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
    ctx.lineWidth = 1.45;
    ctx.shadowBlur = 8 * glow;
    ctx.beginPath();
    ctx.moveTo(spine[0].x, spine[0].y);
    for (let i = 1; i < spine.length; i++) {
      ctx.lineTo(spine[i].x, spine[i].y);
    }
    ctx.stroke();

    // Glowing spine nodes at leg attachment segments
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    for (let i = 0; i < LEG_SEGMENTS.length; i++) {
      const seg = spine[LEG_SEGMENTS[i]];
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Small hollow skeletal ring at the tip of the snout (segment 0)
    const head = spine[0];
    ctx.fillStyle = "#000000";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // Event listeners
  function handlePointerMove(x, y) {
    pointer.x = x;
    pointer.y = y;
    pointer.lastMoveTime = performance.now();
    if (!pointer.hasMoved) {
      pointer.hasMoved = true;
      hintBadge.classList.add("opacity-0");
    }
  }

  window.addEventListener("mousemove", (e) => {
    handlePointerMove(e.clientX, e.clientY);
  });

  window.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length > 0) {
        handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length > 0) {
        handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    { passive: true }
  );

  window.addEventListener("resize", resizeCanvas);

  // Controls UI handlers
  toggleControlsBtn.addEventListener("click", () => {
    controlsPanel.classList.toggle("hidden");
  });

  speedSlider.addEventListener("input", (e) => {
    settings.speedMultiplier = parseFloat(e.target.value);
    speedVal.textContent = `${settings.speedMultiplier.toFixed(1)}x`;
  });

  glowSlider.addEventListener("input", (e) => {
    settings.glowMultiplier = parseFloat(e.target.value);
    glowVal.textContent = `${Math.round(settings.glowMultiplier * 100)}%`;
  });

  idleToggle.addEventListener("change", (e) => {
    settings.autoRoam = e.target.checked;
  });

  resetBtn.addEventListener("click", () => {
    initCreature();
  });

  // Main animation loop
  let lastTime = performance.now();

  function animate(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    ctx.clearRect(0, 0, width, height);

    updateDust();
    updateCreature(dt, now);
    drawCreature();

    requestAnimationFrame(animate);
  }

  resizeCanvas();
  initCreature();
  requestAnimationFrame(animate);
})();
