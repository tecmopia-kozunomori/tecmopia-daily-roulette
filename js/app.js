(function () {
  'use strict';

  const cfg = window.TEKMA_CONFIG;
  const api = new window.RouletteApi(cfg);

  const $ = (id) => document.getElementById(id);
  const views = ['loadingView', 'wheelView', 'resultView', 'doneView', 'errorView'];
  const wheel = $('wheel');
  const wheelStage = $('wheelStage');
  const flickGuide = $('flickGuide');
  const spinButton = $('spinButton');
  const redeemButton = $('redeemButton');
  const confirmModal = $('confirmModal');
  let currentRotation = 0;
  let activeClaim = null;
  let spinning = false;
  let clockTimer = null;
  let loadingTimer = null;
  let pendingSpin = null;
  let dragState = null;

  const segmentData = [
    { id: 'medal10', short: '10枚', icon: '🪙' },
    { id: 'extra1', short: '+1PLAY', icon: '➕' },
    { id: 'lose', short: 'ハズレ', icon: '💧' },
    { id: 'free1', short: '1PLAY無料', icon: '🎟️' },
    { id: 'medal10', short: '10枚', icon: '🪙' },
    { id: 'extra1', short: '+1PLAY', icon: '➕' },
    { id: 'lose', short: 'ハズレ', icon: '💧' },
    { id: 'free1', short: '1PLAY無料', icon: '🎟️' },
    { id: 'medal10', short: '10枚', icon: '🪙' },
    { id: 'extra1', short: '+1PLAY', icon: '➕' },
    { id: 'lose', short: 'ハズレ', icon: '💧' },
    { id: 'free1', short: '1PLAY無料', icon: '🎟️' }
  ];

  const prizeUi = {
    medal10: { icon: '🪙', defaultName: 'メダル10枚', thumb: './assets/prize-medal10.webp?v=9' },
    free1: { icon: '🎟️', defaultName: 'クレーンゲーム 1PLAY無料', thumb: './assets/prize-free1.webp?v=9' },
    extra1: { icon: '➕', defaultName: 'クレーンゲーム 1PLAY増量', thumb: './assets/prize-extra1.webp?v=9' },
    lose: { icon: '💧', defaultName: 'ハズレ', thumb: './assets/prize-lose.webp?v=9', isLose: true }
  };

  function showView(id) {
    views.forEach(v => { $(v).hidden = v !== id; });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setConnection(text, state = 'ok') {
    $('connectionText').textContent = text;
    const card = $('connectionCard');
    card.dataset.state = state;
  }

  function formatToday() {
    const d = new Date();
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function buildSegments() {
    const holder = $('segmentLabels');
    holder.replaceChildren();
    const count = segmentData.length;
    segmentData.forEach((seg, i) => {
      const angle = (360 / count) * i + 360 / count / 2;
      const node = document.createElement('div');
      node.className = `segment-label seg-${seg.id}`;
      node.style.setProperty('--angle', `${angle}deg`);
      node.innerHTML = `<span class="segment-label-inner"><span class="seg-icon">${seg.icon}</span><span>${seg.short}</span></span>`;
      holder.appendChild(node);
    });
    layoutSegments();
  }

  // 画面幅(vw)ではなく「実際に表示されているルーレット直径」を基準に配置する。
  // これによりiPhone/Android/タブレットで特典名の位置が変わりにくくなる。
  function layoutSegments() {
    const size = wheel.clientWidth;
    if (!size) return;

    const radius = Math.round(size * 0.345);
    const width = Math.round(Math.max(62, Math.min(82, size * 0.22)));
    const font = Math.max(9.5, Math.min(11.5, size * 0.0305));
    const icon = Math.round(Math.max(16, Math.min(22, size * 0.056)));
    const height = Math.round(Math.max(30, Math.min(38, size * 0.095)));

    wheel.style.setProperty('--label-radius', `${radius}px`);
    wheel.style.setProperty('--label-width', `${width}px`);
    wheel.style.setProperty('--label-font', `${font}px`);
    wheel.style.setProperty('--label-icon', `${icon}px`);
    wheel.style.setProperty('--label-height', `${height}px`);
  }

  function selectedIndexFor(prizeId) {
    const matches = segmentData
      .map((s, i) => s.id === prizeId ? i : -1)
      .filter(i => i >= 0);
    if (!matches.length) return 0;
    return matches[Math.floor(Math.random() * matches.length)];
  }

  function normalizeDeg(value) {
    return ((value % 360) + 360) % 360;
  }

  function signedDeg(value) {
    const deg = normalizeDeg(value);
    return deg > 180 ? deg - 360 : deg;
  }

  function setLabelsUpright(rotation) {
    const counter = -signedDeg(rotation);
    document.querySelectorAll('.segment-label-inner').forEach(node => {
      node.style.setProperty('--counter-rotation', `${counter}deg`);
    });
  }

  function playSpinSound(durationMs) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const start = ctx.currentTime;
      const duration = durationMs / 1000;
      let t = 0;
      let step = 0.07;
      while (t < duration - 0.18) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = 620;
        gain.gain.setValueAtTime(0.018, start + t);
        gain.gain.exponentialRampToValueAtTime(0.001, start + t + 0.025);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start + t);
        osc.stop(start + t + 0.03);
        t += step;
        step = Math.min(step * 1.045, 0.28);
      }
      setTimeout(() => ctx.close().catch(() => {}), durationMs + 500);
    } catch (_) {}
  }

  function playWinSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t = ctx.currentTime + i * 0.11;
        gain.gain.setValueAtTime(0.06, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      setTimeout(() => ctx.close().catch(() => {}), 1200);
    } catch (_) {}
  }

  function spinTo(prizeId, direction = 1, launchSpeed = 650) {
    const index = selectedIndexFor(prizeId);
    const segmentAngle = 360 / segmentData.length;
    const center = index * segmentAngle + segmentAngle / 2;
    const current = normalizeDeg(currentRotation);
    const targetMod = normalizeDeg(-center);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const dir = direction < 0 ? -1 : 1;
    const speedFactor = Math.max(0, Math.min(1, (Math.abs(launchSpeed) - 220) / 850));
    const turns = reduceMotion ? 1 : 3 + Math.round(speedFactor * 3);
    const duration = reduceMotion ? 800 : 2600 + Math.round(speedFactor * 900);

    let travel;
    if (dir > 0) {
      travel = turns * 360 + normalizeDeg(targetMod - current);
    } else {
      travel = -(turns * 360 + normalizeDeg(current - targetMod));
    }

    currentRotation += travel;
    wheel.style.transitionTimingFunction = 'cubic-bezier(.10,.62,.08,1)';
    wheel.style.transitionDuration = `${duration}ms`;
    wheel.style.transform = `rotate(${currentRotation}deg)`;
    playSpinSound(duration);

    return new Promise(resolve => {
      setTimeout(() => {
        setLabelsUpright(currentRotation);
        resolve();
      }, duration + 120);
    });
  }

  function startPendingSpin(direction = 1, launchSpeed = 650) {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !wheel.animate) return null;

    const dir = direction < 0 ? -1 : 1;
    const degPerSecond = Math.max(420, Math.min(1050, Math.abs(launchSpeed)));
    const duration = 360000 / degPerSecond;
    const baseRotation = currentRotation;
    const startedAt = performance.now();
    const animation = wheel.animate(
      [
        { transform: `rotate(${baseRotation}deg)` },
        { transform: `rotate(${baseRotation + dir * 360}deg)` }
      ],
      { duration, iterations: Infinity, easing: 'linear' }
    );
    return { animation, baseRotation, duration, startedAt, direction: dir };
  }

  function stopPendingSpin(pending) {
    if (!pending) return;
    const elapsed = Math.max(0, performance.now() - pending.startedAt);
    currentRotation = pending.baseRotation + (elapsed / pending.duration) * 360 * pending.direction;
    pending.animation.cancel();
    wheel.style.transitionDuration = '0ms';
    wheel.style.transform = `rotate(${currentRotation}deg)`;
    void wheel.offsetWidth;
  }

  function confetti() {
    const layer = $('confettiLayer');
    layer.replaceChildren();
    const colors = ['#ffea00', '#ff477e', '#7cf6ff', '#b6ff5d', '#ffffff', '#ff8a00'];
    const count = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 18 : 70;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('i');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 190}px`);
      piece.style.setProperty('--delay', `${Math.random() * 0.3}s`);
      piece.style.setProperty('--dur', `${1.5 + Math.random() * 1.7}s`);
      piece.style.background = colors[Math.floor(Math.random() * colors.length)];
      piece.style.transform = `rotate(${Math.random() * 180}deg)`;
      layer.appendChild(piece);
    }
    layer.classList.remove('pop');
    void layer.offsetWidth;
    layer.classList.add('pop');
    setTimeout(() => layer.replaceChildren(), 3500);
  }

  function showResult(data, animate = false) {
    const prize = data.prize || {};
    const ui = prizeUi[prize.id] || { icon: '🎁', defaultName: prize.name || '特典' };
    const isLose = !!ui.isLose;
    activeClaim = isLose ? null : data.claimId;
    $('resultIcon').textContent = ui.icon;
    $('resultPrize').textContent = prize.name || ui.defaultName;
    $('resultThumb').src = ui.thumb || './assets/prize-medal10.webp?v=9';
    $('resultThumb').alt = prize.name || ui.defaultName;
    $('claimLabel').textContent = isLose ? 'ID: --------' : `ID: ${(data.claimId || '--------').slice(0, 12)}`;
    $('validLabel').textContent = isLose ? 'RESULT' : '本日限り有効';
    $('expiryLabel').textContent = isLose ? 'また明日チャレンジ！' : `${formatToday()} 23:59まで`;
    $('resultKicker').textContent = isLose ? '💧 ざんねん… 💧' : '🎉 おめでとう！ 🎉';
    $('resultTitle').textContent = isLose ? '今回の結果は…' : '本日の当たりは…';
    $('staffBox').hidden = isLose;
    $('resultCouponTerms').hidden = isLose || (prize.id !== 'free1' && prize.id !== 'extra1');
    $('resultFinePrint').hidden = isLose;
    $('loseNote').hidden = !isLose;
    showView('resultView');
    if (isLose) {
      clearInterval(clockTimer);
      $('liveClock').textContent = '--:--:--';
    } else {
      startClock();
    }
    if (animate && !isLose) {
      confetti();
      playWinSound();
      $('ticket').classList.add('ticket-pop');
      setTimeout(() => $('ticket').classList.remove('ticket-pop'), 900);
    }
  }

  function startClock() {
    clearInterval(clockTimer);
    const tick = () => {
      const d = new Date();
      $('liveClock').textContent = [d.getHours(), d.getMinutes(), d.getSeconds()]
        .map(v => String(v).padStart(2, '0')).join(':');
    };
    tick();
    clockTimer = setInterval(tick, 1000);
  }

  async function runSpin(direction = 1, launchSpeed = 650) {
    if (spinning || spinButton.disabled) return;
    spinning = true;
    spinButton.disabled = true;
    wheelStage.classList.remove('is-dragging');
    wheelStage.classList.add('is-spinning');
    flickGuide.classList.add('is-spinning');
    $('flickGuideTitle').textContent = 'ルーレット回転中！';
    $('flickGuideText').textContent = '結果が決まるまでそのまま待ってね';
    spinButton.querySelector('.spin-small').textContent = '抽選中…';
    spinButton.querySelector('.spin-main').textContent = '回転中';

    try {
      // はじいた直後から回転し、GASの返答待ちを見せない。
      pendingSpin = startPendingSpin(direction, launchSpeed);
      const result = await api.spin();
      stopPendingSpin(pendingSpin);
      pendingSpin = null;

      if (result.state === 'redeemed') {
        showView('doneView');
        return;
      }
      if (result.state !== 'won' || !result.prize) {
        throw new Error('抽選結果を取得できませんでした。');
      }

      await spinTo(result.prize.id, direction, launchSpeed);
      showResult(result, true);
    } catch (err) {
      stopPendingSpin(pendingSpin);
      pendingSpin = null;
      showError(err);
    } finally {
      spinning = false;
      wheelStage.classList.remove('is-spinning');
      flickGuide.classList.remove('is-spinning');
      $('flickGuideTitle').textContent = 'ルーレットを指ではじいて！';
      $('flickGuideText').textContent = '円をなぞって、勢いよくパッと離してね';
      spinButton.querySelector('.spin-small').textContent = 'うまく回せない場合';
      spinButton.querySelector('.spin-main').textContent = 'タップでも回す';
    }
  }

  function onSpin() {
    runSpin(1, 650);
  }

  function pointerAngle(event) {
    const rect = wheel.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.atan2(event.clientY - cy, event.clientX - cx) * 180 / Math.PI;
  }

  function pointerRadius(event) {
    const rect = wheel.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.hypot(event.clientX - cx, event.clientY - cy);
  }

  function onWheelPointerDown(event) {
    if (spinning || spinButton.disabled || event.button > 0) return;

    const radius = pointerRadius(event);
    if (radius < wheel.clientWidth * 0.13) return;

    wheelStage.setPointerCapture(event.pointerId);
    wheelStage.classList.add('is-dragging');
    wheel.style.transitionDuration = '0ms';

    dragState = {
      pointerId: event.pointerId,
      startRotation: currentRotation,
      startTime: performance.now(),
      lastTime: performance.now(),
      lastAngle: pointerAngle(event),
      velocity: 0,
      travel: 0
    };
  }

  function onWheelPointerMove(event) {
    if (!dragState || event.pointerId !== dragState.pointerId || spinning) return;

    const now = performance.now();
    const angle = pointerAngle(event);
    const delta = signedDeg(angle - dragState.lastAngle);
    const dt = Math.max(8, now - dragState.lastTime);

    // 中心付近や異常なジャンプは無視して、端末ごとのPointer差を吸収。
    if (Math.abs(delta) < 75) {
      currentRotation += delta;
      dragState.travel += Math.abs(delta);
      const sampleVelocity = delta / dt; // deg/ms
      dragState.velocity = dragState.velocity * 0.55 + sampleVelocity * 0.45;
      wheel.style.transform = `rotate(${currentRotation}deg)`;
    }

    dragState.lastAngle = angle;
    dragState.lastTime = now;
  }

  function restoreWeakFlick(state) {
    wheel.style.transitionTimingFunction = 'ease-out';
    wheel.style.transitionDuration = '220ms';
    currentRotation = state.startRotation;
    wheel.style.transform = `rotate(${currentRotation}deg)`;
    setTimeout(() => {
      setLabelsUpright(currentRotation);
      wheel.style.transitionDuration = '0ms';
    }, 230);

    flickGuide.classList.remove('nudge');
    void flickGuide.offsetWidth;
    flickGuide.classList.add('nudge');
    $('flickGuideTitle').textContent = 'もう少し勢いよく！';
    $('flickGuideText').textContent = '円周に沿ってサッとはじいてみてね';
    setTimeout(() => {
      if (!spinning) {
        $('flickGuideTitle').textContent = 'ルーレットを指ではじいて！';
        $('flickGuideText').textContent = '円をなぞって、勢いよくパッと離してね';
      }
    }, 1300);
  }

  function finishWheelPointer(event, cancelled = false) {
    if (!dragState || event.pointerId !== dragState.pointerId) return;

    const state = dragState;
    dragState = null;
    wheelStage.classList.remove('is-dragging');

    try {
      if (wheelStage.hasPointerCapture(event.pointerId)) {
        wheelStage.releasePointerCapture(event.pointerId);
      }
    } catch (_) {}

    if (cancelled || spinning) {
      restoreWeakFlick(state);
      return;
    }

    const elapsed = Math.max(1, performance.now() - state.startTime);
    const averageSpeed = Math.abs(currentRotation - state.startRotation) / elapsed * 1000;
    const releaseSpeed = Math.abs(state.velocity) * 1000;
    const launchSpeed = Math.max(averageSpeed, releaseSpeed);
    const deltaRotation = currentRotation - state.startRotation;
    const direction = Math.sign(state.velocity || deltaRotation) || 1;

    // 小さな触れ・誤操作では1日1回の抽選を消費しない。
    const strongEnough = state.travel >= 18 && launchSpeed >= 115;
    if (!strongEnough) {
      restoreWeakFlick(state);
      return;
    }

    runSpin(direction, Math.max(380, Math.min(1100, launchSpeed)));
  }

  function onWheelKeyDown(event) {
    if (spinning || spinButton.disabled) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      runSpin(1, 650);
    }
  }

  function openConfirm() {
    if (!activeClaim) return;
    confirmModal.hidden = false;
    $('confirmRedeem').focus();
  }

  function closeConfirm() {
    confirmModal.hidden = true;
    redeemButton.focus();
  }

  async function onRedeem() {
    if (!activeClaim) return;
    $('confirmRedeem').disabled = true;
    $('confirmRedeem').textContent = '処理中…';
    try {
      const result = await api.redeem(activeClaim);
      if (result.state !== 'redeemed') throw new Error('使用済み処理に失敗しました。');
      confirmModal.hidden = true;
      clearInterval(clockTimer);
      showView('doneView');
      setConnection('本日の特典は利用済みです', 'done');
    } catch (err) {
      confirmModal.hidden = true;
      showError(err);
    } finally {
      $('confirmRedeem').disabled = false;
      $('confirmRedeem').textContent = '使用済みにする';
    }
  }

  function showError(err) {
    clearInterval(clockTimer);
    $('errorMessage').textContent = err && err.message ? err.message : 'エラーが発生しました。';
    setConnection('接続エラー', 'error');
    showView('errorView');
  }

  async function boot() {
    $('todayLabel').textContent = formatToday();
    buildSegments();
    setLabelsUpright(currentRotation);
    showView('loadingView');
    $('loadingMessage').textContent = 'LINE認証を確認しています';
    setConnection('LINEと接続しています…', 'ok');

    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
      if (!$('loadingView').hidden) {
        $('loadingMessage').textContent = 'もう少しお待ちください…';
      }
    }, 3000);

    try {
      const info = await api.init();
      $('demoBadge').hidden = !info.demo;
      const name = info.profile && info.profile.displayName ? `${info.profile.displayName}さん、` : '';
      setConnection(info.demo ? 'デモモードで動作中' : `${name}LINE認証OK！`, 'ok');
      $('loadingMessage').textContent = '本日の利用状況を確認しています';

      const status = await api.status();
      clearTimeout(loadingTimer);
      if (status.state === 'available') {
        showView('wheelView');
        requestAnimationFrame(() => {
          layoutSegments();
          setLabelsUpright(currentRotation);
        });
        spinButton.disabled = false;
      } else if (status.state === 'won') {
        showResult(status, false);
      } else if (status.state === 'redeemed') {
        showView('doneView');
        setConnection('本日の特典は利用済みです', 'done');
      } else {
        throw new Error('利用状態を確認できませんでした。');
      }
    } catch (err) {
      clearTimeout(loadingTimer);
      showError(err);
    }
  }

  if ('ResizeObserver' in window) {
    const wheelResizeObserver = new ResizeObserver(() => {
      if (!$('wheelView').hidden) layoutSegments();
    });
    wheelResizeObserver.observe(wheel);
  } else {
    window.addEventListener('resize', layoutSegments, { passive: true });
  }

  window.addEventListener('orientationchange', () => {
    setTimeout(layoutSegments, 120);
  });

  wheelStage.addEventListener('pointerdown', onWheelPointerDown);
  wheelStage.addEventListener('pointermove', onWheelPointerMove);
  wheelStage.addEventListener('pointerup', (event) => finishWheelPointer(event, false));
  wheelStage.addEventListener('pointercancel', (event) => finishWheelPointer(event, true));
  wheelStage.addEventListener('keydown', onWheelKeyDown);

  spinButton.addEventListener('click', onSpin);
  redeemButton.addEventListener('click', openConfirm);
  $('cancelRedeem').addEventListener('click', closeConfirm);
  $('confirmRedeem').addEventListener('click', onRedeem);
  $('retryButton').addEventListener('click', () => window.location.reload());
  confirmModal.addEventListener('click', (e) => { if (e.target === confirmModal) closeConfirm(); });

  boot();
})();
