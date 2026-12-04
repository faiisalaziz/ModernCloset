// Stand-in for https://checkout.razorpay.com/v1/checkout.js inside the end-to-end tests only.
// Shows a small dialog with "Pay", "Fail" and "Close". Paying calls https://api.razorpay.com/_e2e/pay,
// which the test intercepts and forwards to the fake Razorpay (it signs exactly like Razorpay does).
(function () {
  function Razorpay(options) {
    this.options = options;
    this.handlers = {};
  }
  Razorpay.prototype.on = function (event, fn) {
    this.handlers[event] = fn;
  };
  Razorpay.prototype.open = function () {
    var options = this.options;
    var handlers = this.handlers;
    var box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Fake Razorpay');
    box.style.cssText = 'position:fixed;inset:auto 16px 16px auto;z-index:99999;background:#fff;border:2px solid #000;padding:16px;font:16px sans-serif';
    box.innerHTML =
      '<p>Fake Razorpay: ₹' + (options.amount / 100).toFixed(2) + '</p>' +
      '<button type="button" data-e2e="pay">Pay</button> <button type="button" data-e2e="fail">Fail</button> <button type="button" data-e2e="close">Close</button>';
    document.body.appendChild(box);
    function call(outcome) {
      return fetch('https://api.razorpay.com/_e2e/pay', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ order_id: options.order_id, outcome: outcome }),
      }).then(function (r) {
        return r.json();
      });
    }
    box.querySelector('[data-e2e=pay]').onclick = function () {
      call('success').then(function (out) {
        box.remove();
        options.handler(out);
      });
    };
    box.querySelector('[data-e2e=fail]').onclick = function () {
      call('fail').then(function (out) {
        if (handlers['payment.failed']) handlers['payment.failed']({ error: out.error });
      });
    };
    box.querySelector('[data-e2e=close]').onclick = function () {
      box.remove();
      if (options.modal && options.modal.ondismiss) options.modal.ondismiss();
    };
  };
  window.Razorpay = Razorpay;
})();
