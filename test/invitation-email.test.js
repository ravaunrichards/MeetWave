import test from "node:test";
import assert from "node:assert/strict";

// Keep this validation contract aligned with the Deno Edge Function.
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

test("accepts normal invitation email addresses", () => {
  for (const email of ["person@example.com", "first.last+meetwave@example.co.uk"]) {
    assert.equal(emailPattern.test(email), true, email);
  }
});

test("rejects malformed invitation email addresses", () => {
  for (const email of ["", "person", "person@", "@example.com", "person@example", "two words@example.com", "person@@example.com"]) {
    assert.equal(emailPattern.test(email), false, email);
  }
});
