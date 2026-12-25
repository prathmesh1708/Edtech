export const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

export const openRazorpayCheckout = async ({
  orderId,
  keyId,
  currency = 'INR',
  planName = 'Subscription Plan',
  amount = 499,
  amountPaise,
  studentName = 'Student',
  studentEmail = '',
  studentContact = '',
  mockMode = false,
  onSuccess,
  onFailure,
}) => {
  const finalAmountPaise = Number.isFinite(amountPaise) ? amountPaise : Math.round(Number(amount) * 100);

  if (mockMode) {
    simulateRazorpayModal(
      {
        orderId,
        amount: finalAmountPaise,
        currency,
        description: `Subscription: ${planName}`,
      },
      onSuccess,
      onFailure
    );
    return;
  }

  const loaded = await loadRazorpayScript();
  const razorpayKey = keyId || import.meta.env.VITE_RAZORPAY_KEY_ID || '';

  if (!loaded || !window.Razorpay) {
    if (onFailure) {
      onFailure({
        reason: 'Could not load Razorpay Checkout. Please check your internet connection and retry.',
        code: 'SCRIPT_LOAD_FAILED',
      });
    }
    return;
  }

  if (!razorpayKey || !orderId) {
    if (onFailure) {
      onFailure({
        reason: 'Payment gateway order could not be initialized. Please try again.',
        code: 'ORDER_INIT_FAILED',
      });
    }
    return;
  }

  const options = {
    key: razorpayKey,
    order_id: orderId,
    amount: finalAmountPaise,
    currency,
    name: 'Study Wisely EdTech',
    description: `Subscription: ${planName}`,
    image: 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png',
    handler: function (response) {
      if (onSuccess) {
        onSuccess({
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_order_id: response.razorpay_order_id || orderId,
          razorpay_signature: response.razorpay_signature,
          paymentId: response.razorpay_payment_id,
          orderId: response.razorpay_order_id || orderId,
          signature: response.razorpay_signature,
          amount,
          planName,
        });
      }
    },
    prefill: {
      name: studentName || undefined,
      email: studentEmail || undefined,
      contact: studentContact || undefined,
    },
    notes: {
      institution: 'Study Wisely Academy',
      plan: planName,
    },
    theme: {
      color: '#4F6EF7',
    },
    modal: {
      ondismiss: function () {
        if (onFailure) {
          onFailure({
            reason: 'Payment Modal Closed by User',
            code: 'PAYMENT_CANCELLED',
          });
        }
      },
    },
  };

  try {
    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', function (response) {
      if (onFailure) {
        onFailure({
          reason: response?.error?.description || 'Payment Failed',
          code: response?.error?.code || 'PAYMENT_FAILED',
        });
      }
    });
    rzp.open();
  } catch (err) {
    if (onFailure) {
      onFailure({
        reason: err?.message || 'Unable to open Razorpay checkout',
        code: 'CHECKOUT_ERROR',
      });
    }
  }
};

// Only invoked when the backend explicitly returns mockMode: true (local dev only).
const simulateRazorpayModal = (options, onSuccess, onFailure) => {
  const existing = document.getElementById('razorpay-test-modal');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'razorpay-test-modal';
  overlay.style.position = 'fixed';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.width = '100vw';
  overlay.style.height = '100vh';
  overlay.style.backgroundColor = 'rgba(15, 23, 42, 0.75)';
  overlay.style.backdropFilter = 'blur(6px)';
  overlay.style.zIndex = '999999';
  overlay.style.display = 'flex';
  overlay.style.justifyContent = 'center';
  overlay.style.alignItems = 'center';
  overlay.style.fontFamily = 'system-ui, -apple-system, sans-serif';

  overlay.innerHTML = `
    <div style="background: #ffffff; border-radius: 20px; width: 420px; max-width: 90vw; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.3); border: 1px solid #e2e8f0; text-align: center;">
      <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 16px;">
        <div style="background: #EEF2FF; padding: 10px; border-radius: 12px;">
          <img src="https://cdn-icons-png.flaticon.com/512/3135/3135715.png" width="32" height="32" alt="Logo" />
        </div>
        <div style="text-align: left;">
          <h3 style="margin: 0; font-size: 16px; color: #1E293B; font-weight: 800;">Razorpay Dev Mock</h3>
          <span style="font-size: 12px; color: #64748B;">Local testing only</span>
        </div>
      </div>

      <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 16px; margin-bottom: 20px; text-align: left;">
        <div style="font-size: 11px; text-transform: uppercase; color: #64748B; font-weight: 700; margin-bottom: 4px;">Plan Selected</div>
        <div style="font-size: 15px; font-weight: 800; color: #0F172A; margin-bottom: 8px;">${options.description}</div>
        <div style="display: flex; justify-content: space-between; align-items: baseline; border-top: 1px solid #E2E8F0; padding-top: 8px;">
          <span style="font-size: 12px; color: #475569;">Total Amount Due:</span>
          <span style="font-size: 22px; font-weight: 900; color: #2563EB;">₹${options.amount / 100}</span>
        </div>
      </div>

      <div style="display: flex; flex-direction: column; gap: 10px;">
        <button id="rzp-btn-success" style="width: 100%; padding: 12px; border-radius: 10px; border: none; background: #22C55E; color: #ffffff; font-weight: 800; font-size: 14px; cursor: pointer;">
          Simulate Payment SUCCESS (₹${options.amount / 100})
        </button>
        <button id="rzp-btn-failure" style="width: 100%; padding: 12px; border-radius: 10px; border: none; background: #EF4444; color: #ffffff; font-weight: 800; font-size: 14px; cursor: pointer;">
          Simulate Payment FAILURE / CANCEL
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  document.getElementById('rzp-btn-success').onclick = () => {
    overlay.remove();
    const pid = `pay_mock_${Date.now()}`;
    if (onSuccess) {
      onSuccess({
        razorpay_payment_id: pid,
        razorpay_order_id: options.orderId,
        razorpay_signature: 'sig_dev_mock',
        paymentId: pid,
        orderId: options.orderId,
        signature: 'sig_dev_mock',
        amount: options.amount / 100,
        planName: options.description,
      });
    }
  };

  document.getElementById('rzp-btn-failure').onclick = () => {
    overlay.remove();
    if (onFailure) {
      onFailure({
        reason: 'Payment authorization declined or canceled',
        code: 'PAYMENT_FAILED',
      });
    }
  };
};
