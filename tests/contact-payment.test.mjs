// Guards the published contact address (#21) and Zelle destination (#24) on the homepage.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const CONTACT = "burntheships23@proton.me";
const paymentCard = home.slice(
  home.indexOf("<h3>Payment &amp; cancellation</h3>"),
  home.indexOf('<section id="about"'),
);

test("the JSON-LD, cancellation copy and mailto links all use the confirmed contact address", () => {
  const jsonLd = [...home.matchAll(/"email": "([^"]+)"/g)].map((row) => row[1]);
  const mailtos = [...home.matchAll(/href="mailto:([^"]+)"/g)].map((row) => row[1]);
  assert.deepEqual({ jsonLd, mailtos }, { jsonLd: [CONTACT], mailtos: [CONTACT, CONTACT, CONTACT] });
});

test("the old contact address no longer appears on the homepage", () => {
  assert.doesNotMatch(home, /info@mathwithhenry\.com/);
});

test("the Zelle copy and reference show the confirmed recipient name and phone", () => {
  const shown = {
    copy: paymentCard.includes("via Zelle to Henry Oglesby at 470-841-2774."),
    reference: paymentCard.includes(">Zelle · Henry Oglesby · 470-841-2774<"),
  };
  assert.deepEqual(shown, { copy: true, reference: true });
});

test("the old Zelle destination is gone from the homepage", () => {
  assert.doesNotMatch(home, /wilmaoglesby|icloud\.com/i);
});
