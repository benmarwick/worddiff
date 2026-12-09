/* htmlwidgets binding for worddiff. Copyright (c) 2026 Ben Marwick. MIT licence. */
HTMLWidgets.widget({
  name: 'worddiff',
  type: 'output',
  factory: function (el, width, height) {
    var handle = null;
    function emit(name, value) {
      if (HTMLWidgets.shinyMode && window.Shiny && window.Shiny.setInputValue) {
        window.Shiny.setInputValue(el.id + '_' + name, value, { priority: 'event' });
      }
    }
    // The R session reports on a meaning-model download or disk edit with these messages.
    if (HTMLWidgets.shinyMode && window.Shiny && window.Shiny.addCustomMessageHandler && !window.__worddiffMeaning) {
      window.__worddiffMeaning = true;
      window.Shiny.addCustomMessageHandler('worddiff-meaning', function (m) {
        var target = m && m.id ? document.getElementById(m.id) : null;
        if (target && target.__worddiff && target.__worddiff.meaningStatus) target.__worddiff.meaningStatus(m);
      });
      window.Shiny.addCustomMessageHandler('worddiff-toast', function (m) {
        var target = m && m.id ? document.getElementById(m.id) : null;
        if (target && target.__worddiff && target.__worddiff.notify) target.__worddiff.notify(m.message);
      });
    }
    return {
      renderValue: function (x) {
        if (handle) handle.update(x);
        else { handle = window.Worddiff.render(el, x, { emit: emit, shiny: HTMLWidgets.shinyMode }); el.__worddiff = handle; }
      },
      resize: function () { if (handle) handle.resize(); }
    };
  }
});
