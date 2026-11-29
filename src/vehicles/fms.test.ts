import { describe, expect, it } from "vitest";
import {
  FMS_STATES,
  fmsStatusColor,
  fmsStatusText,
  isFmsStatus,
  isSpeechRequest,
  SPEECH_REQUESTS,
  speechRequestColor,
  speechRequestText,
} from "./fms";

describe("FMS", () => {
  it("knows the states 1 to 4 and 6 to 8, with their meaning", () => {
    expect(FMS_STATES).toEqual([1, 2, 3, 4, 6, 7, 8]);
    expect(FMS_STATES.map(fmsStatusText)).toEqual([
      "Einsatzbereit über Funk",
      "Einsatzbereit auf Wache",
      "Rahmeneinsatz übernommen",
      "Am Einsatzort",
      "Nicht einsatzbereit",
      "Patient aufgenommen",
      "Am Transportziel",
    ]);
  });

  it("takes 5 and 0 as a Sprechwunsch, not as a state", () => {
    expect(SPEECH_REQUESTS).toEqual([5, 0]);
    expect(SPEECH_REQUESTS.map(speechRequestText)).toEqual([
      "Sprechwunsch",
      "Priorisierter Sprechwunsch",
    ]);
    for (const value of [0, 5]) {
      expect(isFmsStatus(value)).toBe(false);
      expect(isSpeechRequest(value)).toBe(true);
    }
  });

  it("refuses anything else", () => {
    for (const value of [9, -1, 2.5, "2", null, undefined, Number.NaN]) {
      expect(isFmsStatus(value)).toBe(false);
      expect(isSpeechRequest(value)).toBe(false);
    }
    expect(isFmsStatus(3)).toBe(true);
  });

  it("colours the states by group, and a Sprechwunsch by urgency", () => {
    expect(FMS_STATES.map(fmsStatusColor)).toEqual([
      "green",
      "green",
      "orange",
      "orange",
      "gray",
      "blue",
      "blue",
    ]);
    expect(speechRequestColor(5)).toBe("yellow");
    expect(speechRequestColor(0)).toBe("red");
  });
});
