import { describe, expect, it } from "vitest";

import { newRequests, requestsToShow } from "./friendRequestQueue";

describe("requestsToShow", () => {
  it("puts the newest arrival first, then the ones already waiting", () => {
    expect(
      requestsToShow(["a", "b", "c", "d"], ["b", "d"], () => false),
    ).toEqual(["d", "b", "a", "c"]);
  });

  it("leaves out requests that were set aside", () => {
    expect(requestsToShow(["a", "b"], ["a"], (id) => id === "a")).toEqual([
      "b",
    ]);
  });
});

describe("newRequests", () => {
  it("treats nothing as new when the app opens", () => {
    expect(newRequests(["a", "b"])).toEqual([]);
  });

  it("finds a request that arrives later, or is sent again", () => {
    expect(newRequests(["a", "b"], ["a"])).toEqual(["b"]);
    expect(newRequests(["a"], [])).toEqual(["a"]);
  });
});
