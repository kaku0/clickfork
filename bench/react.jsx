import React, { useState } from "react";
import { createRoot } from "react-dom/client";

const variation = location.pathname.split("/")[2];
const edited = variation === "edited";

function Billing() {
  const [detail, setDetail] = useState(false);
  const [plan, setPlan] = useState("");
  const [price, setPrice] = useState("");
  const [receipt, setReceipt] = useState("");
  const [notice, setNotice] = useState("");
  const [yearly, setYearly] = useState(false);
  return (
    <main>
      <h1>{variation === "original" ? "My account" : "Billing overview"}</h1>
      <button onClick={() => setDetail(true)}>View plan</button>
      {detail && (
        <section>
          <h2>Plan details</h2>
          <button
            onClick={() => {
              if (!edited) setPlan("12 seats available");
            }}
          >
            Show seats
          </button>
          <p>{plan}</p>
        </section>
      )}
      <button aria-pressed={yearly} onClick={() => setYearly(!yearly)}>
        Annual billing
      </button>
      <button onClick={async () => setPrice(await (await fetch("/quote")).text())}>Get quote</button>
      <p>{price}</p>
      <button
        onClick={() => setTimeout(() => setReceipt("Receipt ready"), variation === "original" ? 30 : 420)}
      >
        Show receipt
      </button>
      <p>{receipt}</p>
      <button onClick={() => setNotice(edited ? "Renews in 5 days" : "Renews in 7 days")}>
        Renewal date
      </button>
      <p>{notice}</p>
    </main>
  );
}
createRoot(document.getElementById("app")).render(<Billing />);
