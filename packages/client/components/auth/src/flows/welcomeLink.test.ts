import { expect, test } from "vitest";

import { emailFromHash } from "./welcomeLink";

const link = (text: string) => `#${Buffer.from(text).toString("base64url")}`;

test("reads the email a welcome link carries", () => {
  // different lengths, since the link leaves out base64 padding
  for (const email of ["a@b.co", "ab@b.co", "abc@b.co", "m.z+vof@example.com"])
    expect(emailFromHash(link(email))).toBe(email);
});

test("ignores anything that isn't an email", () => {
  for (const hash of ["", "#", "#%%%", link("<b>hi</b>"), link("not an email")])
    expect(emailFromHash(hash)).toBeUndefined();
});
