document.body.addEventListener('htmx:afterSwap', (e) => {
  htmx.addClass(e.detail.elt, 'fresh');
});
document.body.addEventListener('htmx:after:swap', () => {}); // already htmx 4
htmx.on('htmx:validation:failed', () => {});
htmx.config.timeout = 5000;
htmx.config.defaultTimeout = 0;
htmx.defineExtension('my-ext', { onEvent() {} });
htmx.removeClass(el, 'x');
htmx.find('#a'); // still available
