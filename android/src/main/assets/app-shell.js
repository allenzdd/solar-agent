(() => {
  const root = document.documentElement;
  if (!root || !document.head || root.hasAttribute('data-android-app')) return;
  root.setAttribute('data-android-app', '');

  const style = document.createElement('style');
  style.textContent = `
    html[data-android-app], [data-android-app] body[data-view="phone"] {
      height: 100%;
      min-height: 0;
      padding: 0;
      overflow: hidden;
    }
    [data-android-app] .screen {
      --android-nav-height: calc(62px + var(--android-safe-bottom, 0px));
    }
    [data-android-app] .phone-slot, [data-android-app] .phone {
      width: 100% !important;
      height: 100% !important;
      transform: none !important;
    }
    [data-android-app] :is(.phone, .screen) {
      overflow: hidden;
      border-radius: 0;
    }
    [data-android-app] [data-view="phone"] .phone::after,
    [data-android-app] [data-view="phone"] .phone-cameras,
    [data-android-app] :is(.statusbar, .view-toolbar) {
      display: none;
    }
    [data-android-app] .screen > :is(.page, .picker, .xiaoyuan, .pdetail, .ess-soc-page,
        .xr-drawer, .xs-layer, .so-layer, .mm-layer, .hd-layer, .co-layer, .dp-layer, .tf-layer) {
      top: var(--android-safe-top, 0px);
    }
    [data-android-app] .screen > :is(.picker, .xiaoyuan, .pdetail, .ess-soc-page,
        .xr-drawer, .xs-layer, .so-layer, .mm-layer, .hd-layer, .co-layer, .dp-layer, .tf-layer) {
      bottom: var(--android-safe-bottom, 0px);
    }
    [data-android-app] .page {
      bottom: var(--android-nav-height);
    }
    [data-android-app] .tabbar {
      height: var(--android-nav-height);
      padding-bottom: var(--android-safe-bottom, 0px);
    }
    [data-android-app] :is(.xr-drawer, .xs-layer, .so-layer, .mm-layer, .hd-layer,
        .co-layer, .dp-layer, .tf-layer, .ess-soc-page) {
      border-radius: 0;
    }
    [data-android-app] .pick-sheet {
      padding-bottom: calc(16px + var(--android-safe-bottom, 0px));
    }
  `;
  document.head.append(style);

  window.solarAndroidInsets = (top, bottom) => {
    root.style.setProperty('--android-safe-top', top + 'px');
    root.style.setProperty('--android-safe-bottom', bottom + 'px');
  };

  let appearanceChannel;
  const updateAppearance = () => {
    appearanceChannel?.postMessage(root.dataset.theme === 'light' ? 'light' : 'dark');
  };
  new MutationObserver(updateAppearance).observe(root, {
    attributes: true,
    attributeFilter: ['data-theme']
  });
  window.addEventListener('message', event => {
    if (event.data !== 'solar-appearance' || !event.ports[0]) return;
    appearanceChannel = event.ports[0];
    updateAppearance();
  });

  document.addEventListener('click', event => {
    if (!event.isTrusted || !event.target.closest?.('#xy-mic')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    location.href = 'solar-agent://voice';
  }, true);

  window.solarAndroidVoiceResult = text => {
    const input = document.getElementById('xy-input');
    if (!input || !input.getClientRects().length) return;
    input.value = (input.value + ' ' + text).trim();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  };

  window.solarAndroidBack = () => {
    const active = document.activeElement;
    const dialog = active?.closest('[role="dialog"]');
    const dismiss = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    if (active && (!active.dispatchEvent(dismiss) || (dialog && !dialog.getClientRects().length))) {
      return true;
    }
    const button = ['#page-settings.open .bk', '#picker.open .bk',
      '#xiaoyuan.open .bk', '#plant-detail.show .pd-back']
      .map(selector => document.querySelector(selector)).find(Boolean);
    if (!button) return false;
    button.click();
    return true;
  };
})();
