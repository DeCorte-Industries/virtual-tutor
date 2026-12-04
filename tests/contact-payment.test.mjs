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
const payPlate = home.slice(home.indexOf('class="pay-band"'), home.indexOf('<section id="about"'));
const recipientHtml = payPlate.match(/<p class="pay-recipient">([\s\S]*?)<\/p>/)?.[1] ?? "";
// Visible text only: tags used to keep the phone on one line must not change what visitors read.
const recipientText = recipientHtml.replace(/<[^>]+>/g, "");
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

test("the Zelle copy and recipient label show the confirmed name and phone", () => {
  const shown = {
    copy: paymentCard.includes("via Zelle to Henry Oglesby at 470-841-2774."),
    label: recipientText,
  };
  assert.deepEqual(shown, { copy: true, label: "Zelle · Henry Oglesby · 470-841-2774" });
});

test("the rates section's only Zelle destination is the confirmed one, with no email", () => {
  const via = paymentCard.match(/via Zelle to ([^.]+)\./)?.[1] ?? "";
  assert.deepEqual(
    { via, label: recipientText, hasEmail: [via, recipientText].some((text) => /@/.test(text)) },
    {
      via: "Henry Oglesby at 470-841-2774",
      label: "Zelle · Henry Oglesby · 470-841-2774",
      hasEmail: false,
    },
  );
});

test("the recipient phone is marked nowrap and the visible text stays the same", () => {
  assert.deepEqual(
    { text: recipientText, phone: /<span class="nowrap">470-841-2774<\/span>/.test(recipientHtml) },
    { text: "Zelle · Henry Oglesby · 470-841-2774", phone: true },
  );
});

test("the recipient is a ruled label, not a button, and has no button role or aria", () => {
  const tag = payPlate.match(/<(\w+)[^>]*class="pay-recipient"[^>]*>/)?.[0] ?? "";
  assert.deepEqual(
    {
      tag: tag.match(/^<(\w+)/)?.[1] ?? "",
      role: /\srole=/.test(tag),
      aria: /\saria-/.test(tag),
      isButton: /btn|button/i.test(tag),
    },
    { tag: "p", role: false, aria: false, isButton: false },
  );
});

test("the rates section no longer uses a Zelle ghost button", () => {
  const rates = home.slice(home.indexOf('<section id="rates"'), home.indexOf('<section id="about"'));
  assert.equal(/btn-static|btn-ghost|aria-label="Pay with Zelle/.test(rates), false);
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
