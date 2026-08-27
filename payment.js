export async function processPayment(orderId, amount) {
  const res = await fetch("/api/payments", {
    method: "POST",
    body: JSON.stringify({ orderId, amount }),
  });
  const data = await res.json();
  return data.transactionId;
}

   // trigger review
