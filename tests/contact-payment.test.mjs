// Guards the published site contact address and the Zelle destination (#24) on the homepage.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const CONTACT = "info@mathwithhenry.com";
const paymentCard = home.slice(
  home.indexOf("<h3>Payment &amp; cancellation</h3>"),
  home.indexOf('<section id="about"'),
);
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

test("the JSON-LD, cancellation copy and mailto links all use the confirmed contact address", () => {
  const jsonLd = [...home.matchAll(/"email": "([^"]+)"/g)].map((row) => row[1]);
  const mailtos = [...home.matchAll(/href="mailto:([^"]+)"/g)].map((row) => row[1]);
  assert.deepEqual({ jsonLd, mailtos }, { jsonLd: [CONTACT], mailtos: [CONTACT, CONTACT, CONTACT] });
});

test("every email address on the homepage is the confirmed contact address", () => {
  const emails = [...home.matchAll(EMAIL)].map((row) => row[0]);
  assert.deepEqual([...new Set(emails)], [CONTACT]);
});

test("the Zelle copy and reference show the confirmed recipient name and phone", () => {
  const shown = {
    copy: paymentCard.includes("via Zelle to Henry Oglesby at 470-841-2774."),
    reference: paymentCard.includes(">Zelle · Henry Oglesby · 470-841-2774<"),
  };
  assert.deepEqual(shown, { copy: true, reference: true });
});

test("the payment card's only Zelle destination is the confirmed one, with no email", () => {
  const via = paymentCard.match(/via Zelle to ([^.]+)\./)?.[1] ?? "";
  const reference = paymentCard.match(/>Zelle · ([^<]+)</)?.[1] ?? "";
  const label = paymentCard.match(/aria-label="Pay with Zelle to ([^"]+)"/)?.[1] ?? "";
  assert.deepEqual(
    { via, reference, label, hasEmail: [via, reference, label].some((text) => /@/.test(text)) },
    {
      via: "Henry Oglesby at 470-841-2774",
      reference: "Henry Oglesby · 470-841-2774",
      label: "Henry Oglesby at 470-841-2774",
      hasEmail: false,
    },
  );
});

test("paymentCard zelleQrImage: the file exists and the img has alt, width, and height", () => {
  const img = paymentCard.match(/<img\b[^>]*class="zelle-qr"[^>]*>/)?.[0] ?? "";
  const attr = (name) => img.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
  assert.deepEqual(
    {
      exists: existsSync(new URL("../public/images/zelle-qr.webp", import.meta.url)),
      src: attr("src"),
      alt: attr("alt"),
      width: attr("width"),
      height: attr("height"),
    },
    {
      exists: true,
      src: "images/zelle-qr.webp",
      alt: "Zelle QR code to pay Henry Oglesby",
      width: "400",
      height: "421",
    },
  );
});
