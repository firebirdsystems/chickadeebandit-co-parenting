import { describe, it, expect, beforeAll } from "vitest";
import {
  compileCycle,
  mergeScheduleVersion,
  agreedVersion,
  openAmendment,
  amendmentStance,
  canSignAmendment,
  scheduleNoticeAudience,
  toDayNumber,
  fromDayNumber,
  daysBetween,
  addDays,
  normalizeCycle,
  custodyKeyForDate,
  baseParentForDate,
  effectiveForDate,
  assignmentsForRange,
  mergeBlocks,
  buildCalendarEvents,
  validateSwap,
  buildCustodyDays,
  nextTransition,
  fmtExchangeTime,
  upcomingTransitions,
  groupNotesByTransition,
  notesForTransition, describeScheduleChange,
  draftProposalTerms, draftSendBlocker,
  soleCoParentCandidate, lockedSwapOverrides, holidayApplies, retagHolidayRules, mergeSwapRecord, canMemberAgreeToSwap,
  pairingState, messagesCoParent, hubMessagesUrl,
  recentTransitions, exchangeOutcome, actualParentForDay, parentingTimeSummary,
  HOLIDAY_PRESETS, easterSunday, holidaySpan, holidayForDate, nextHolidayOccurrence, describeHolidayRule,
  cleanHolidayRule, holidayRulesBlocker, holidayProposalTerms, holidayRuleReadable, holidaySnapshot, mergeHolidayVersion, parseHolidayRules, calendarCell,
  CYCLE_PRESETS, nameForCycle, presetForCycle, cycleAnchorHint,
  weekdayOf, visitingWeekdays, formatWeekdaySpan,
  withinEffectiveWindow, scheduleHasEnded, calendarCell, monthBounds,
  SWAP_HORIZON_DAYS, swapIsStalled, swapStallReason, swapPartyIssue,
  versionSignatures, childrenOpenForNewSchedule, scheduleProposalTerms,
  parseCycleInput, fmtHandoffDay, timeZoneChoices, unilateralStance, timeZoneDefaultSource, scheduleSnapshot,
} from "../src/logic.js";

const PA = "parent-a";
const PB = "parent-b";

// A Monday anchor keeps the alternating-weeks / 2-2-3 math easy to reason about.
const schedule = (over = {}) => ({
  id: "sch-1",
  child_id: "kid-1",
  pattern: "alternating_weeks",
  cycle: null,
  cycle_length: null,
  anchor_date: "2026-01-05", // Monday
  parent_a_id: PA,
  parent_b_id: PB,
  status: "active",
  ...over,
});

describe("date helpers", () => {
  it("round-trips a date through day numbers", () => {
    expect(fromDayNumber(toDayNumber("2026-07-04"))).toBe("2026-07-04");
  });
  it("daysBetween is signed", () => {
    expect(daysBetween("2026-01-01", "2026-01-08")).toBe(7);
    expect(daysBetween("2026-01-08", "2026-01-01")).toBe(-7);
  });
  it("addDays crosses month and year boundaries", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("addDays is DST-agnostic (spring-forward week stays 24h/day)", () => {
    // US DST 2026 begins Sun Mar 8. Adding 7 days must land exactly a week later.
    expect(addDays("2026-03-06", 7)).toBe("2026-03-13");
  });
});

describe("normalizeCycle", () => {
  it("parses a JSON string", () => {
    expect(normalizeCycle('["a","b","b"]')).toEqual(["a", "b", "b"]);
  });
  it("accepts an array and strips junk", () => {
    expect(normalizeCycle(["a", "x", "b", 3])).toEqual(["a", "b"]);
  });
  it("returns [] for malformed input", () => {
    expect(normalizeCycle("not json")).toEqual([]);
    expect(normalizeCycle(null)).toEqual([]);
  });
});

describe("alternating_weeks", () => {
  const s = schedule();
  it("parent A holds the anchor week (days 0-6)", () => {
    for (let d = 0; d < 7; d++) {
      expect(baseParentForDate(s, addDays(s.anchor_date, d))).toBe(PA);
    }
  });
  it("parent B holds the second week (days 7-13)", () => {
    for (let d = 7; d < 14; d++) {
      expect(baseParentForDate(s, addDays(s.anchor_date, d))).toBe(PB);
    }
  });
  it("wraps to parent A at day 14", () => {
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 14))).toBe("a");
  });
  it("works for dates before the anchor (negative offset)", () => {
    // day -1 is the last day of the prior B-week
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -1))).toBe("b");
    // day -7 begins that prior B-week
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -7))).toBe("b");
    // day -8 is back to an A-week
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -8))).toBe("a");
  });
});

describe("two_two_three", () => {
  const s = schedule({ pattern: "two_two_three" });
  const keys = Array.from({ length: 14 }, (_, d) =>
    custodyKeyForDate(s, addDays(s.anchor_date, d))
  );
  it("follows the canonical 2-2-3 pattern over 14 days", () => {
    expect(keys).toEqual(
      ["a", "a", "b", "b", "a", "a", "a", "b", "b", "a", "a", "b", "b", "b"]
    );
  });
  it("neither parent is ever away more than 3 days running", () => {
    const twoWeeks = keys.concat(keys); // wrap-around check
    let run = 1;
    for (let i = 1; i < twoWeeks.length; i++) {
      run = twoWeeks[i] === twoWeeks[i - 1] ? run + 1 : 1;
      expect(run).toBeLessThanOrEqual(3);
    }
  });
  it("wraps cleanly at day 14", () => {
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 14))).toBe("a");
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 15))).toBe("a");
  });
});

describe("alternating_weekends", () => {
  const s = schedule({ pattern: "alternating_weekends" });
  const keys = Array.from({ length: 14 }, (_, d) =>
    custodyKeyForDate(s, addDays(s.anchor_date, d))
  );

  it("gives parent B Friday through Sunday of the first week only", () => {
    expect(keys).toEqual([
      "a", "a", "a", "a", "b", "b", "b",
      "a", "a", "a", "a", "a", "a", "a",
    ]);
  });

  it("lands parent B's block on an actual Fri/Sat/Sun", () => {
    // The anchor is a Monday, so the pattern's weekday alignment is real and
    // not just an index coincidence — this is the assumption anchorHint states.
    for (const d of [4, 5, 6]) {
      const date = new Date(`${addDays(s.anchor_date, d)}T00:00:00Z`);
      expect([5, 6, 0]).toContain(date.getUTCDay());
      expect(custodyKeyForDate(s, addDays(s.anchor_date, d))).toBe("b");
    }
  });

  it("skips the intervening weekend, so B gets every OTHER weekend", () => {
    for (const d of [11, 12, 13]) {
      expect(custodyKeyForDate(s, addDays(s.anchor_date, d))).toBe("a");
    }
    // ...and B's next weekend is exactly 14 days after the first.
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 18))).toBe("b");
  });

  it("wraps cleanly at day 14 and resolves before the anchor", () => {
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 14))).toBe("a");
    // The week immediately before the anchor is the off week, so the Friday
    // three days back is still A's; B's previous weekend is a week earlier.
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -3))).toBe("a");
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -10))).toBe("b"); // prior Fri
    expect(custodyKeyForDate(s, addDays(s.anchor_date, -7))).toBe("a");
  });

  it("produces two transitions per fortnight in the materialized days", () => {
    const rows = buildCustodyDays([s], [], {
      startDate: s.anchor_date,
      endDate: addDays(s.anchor_date, 13),
    });
    const transitions = rows.filter((r) => r.is_transition).map((r) => r.day);
    // Handoff to B on the Friday, back to A on the Monday.
    expect(transitions).toEqual([addDays(s.anchor_date, 4), addDays(s.anchor_date, 7)]);
  });
});

describe("custom cycle", () => {
  const s = schedule({ pattern: "custom", cycle: '["a","a","a","b"]', cycle_length: 4 });
  it("indexes into the cycle and wraps", () => {
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 0))).toBe("a");
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 3))).toBe("b");
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 4))).toBe("a"); // wrap
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 7))).toBe("b");
  });
  it("returns null for an empty cycle", () => {
    const bad = schedule({ pattern: "custom", cycle: "[]" });
    expect(custodyKeyForDate(bad, bad.anchor_date)).toBeNull();
  });
});

describe("named cycle shapes", () => {
  const preset = (key) => CYCLE_PRESETS.find((p) => p.key === key);
  const swap = (cycle) => cycle.map((d) => (d === "a" ? "b" : "a"));
  const rotate = (cycle, n) => cycle.slice(n).concat(cycle.slice(0, n));

  it("ships every preset complete, over a whole number of weeks", () => {
    // These are presets over `custom`, not enum patterns, so nothing validates
    // their shape on the way in. If one is entered wrong here, two parents
    // countersign a schedule that is not the pattern they asked for.
    for (const p of CYCLE_PRESETS) {
      expect(p.cycle.length % 7, p.key).toBe(0);
      expect(p.cycle.length, p.key).toBeLessThanOrEqual(14);
      expect(p.hint.length, p.key).toBeGreaterThan(20);
      expect(p.label.length, p.key).toBeGreaterThan(2);
      expect(p.name.length, p.key).toBeGreaterThan(2);
    }
    expect(CYCLE_PRESETS.map((p) => p.key)).toEqual([
      "two_two_five_five", "three_four_four_three", "four_three",
      "every_other_weekend", "every_other_weekend_midweek",
    ]);
  });

  it("splits the two even presets in half and gives the rest the share their name implies", () => {
    const share = (key) => {
      const cycle = preset(key).cycle;
      return Math.round((cycle.filter((d) => d === "b").length / cycle.length) * 1000) / 10;
    };
    expect(share("two_two_five_five")).toBe(50);
    expect(share("three_four_four_three")).toBe(50);
    expect(share("four_three")).toBe(42.9);
    expect(share("every_other_weekend")).toBe(14.3);
    expect(share("every_other_weekend_midweek")).toBe(28.6);
  });

  it("puts the weekend presets' nights on the weekend, counted from a Monday anchor", () => {
    // These shapes ARE the calendar weekend, so an array written one position
    // out is a schedule that misses the weekend entirely and still looks fine.
    // 2026-03-02 is a Monday; Friday is offset 4 and Saturday 5.
    const monday = "2026-03-02";
    const bNights = (key) => {
      const cycle = preset(key).cycle;
      const s = schedule({ pattern: "custom", cycle: JSON.stringify(cycle), cycle_length: cycle.length, anchor_date: monday });
      return cycle.map((_, i) => i).filter((i) => custodyKeyForDate(s, addDays(monday, i)) === "b");
    };
    expect(bNights("every_other_weekend")).toEqual([4, 5]);
    // The same weekend, plus the Wednesday of each week.
    expect(bNights("every_other_weekend_midweek")).toEqual([2, 4, 5, 9]);
  });

  it("names the two weekend shapes apart, because the phrase is used for both", () => {
    // The whole reason these carry their nights. A parent who means Friday and
    // Saturday and picks the option called "alternating weekends" agrees to
    // half again as many overnights, and countersigns it.
    // Anchored, because a weekday name is only meaningful against one.
    const twoNight = nameForCycle(preset("every_other_weekend").cycle, "2026-03-02");
    const threeNight = nameForCycle(compileCycle("alternating_weekends"), "2026-03-02");
    expect(twoNight).toBe("Every other weekend (Fri–Sat)");
    expect(threeNight).toBe("Alternating weekends (Fri–Sun)");
    expect(twoNight).not.toBe(threeNight);
    for (const name of [twoNight, threeNight]) expect(name).toMatch(/Fri/);
  });

  it("names a weekly pattern written out as a fortnight by the same name", () => {
    // "The sequence repeats" invites writing 4-3 twice; the engine's modulo
    // produces identical days either way, so the label must not disagree.
    const weekly = preset("four_three").cycle;
    expect(nameForCycle(weekly)).toBe("4-3 rotation");
    expect(nameForCycle([...weekly, ...weekly])).toBe("4-3 rotation");
    const s = schedule({ pattern: "custom", cycle: JSON.stringify([...weekly, ...weekly]), cycle_length: 14 });
    expect(Array.from({ length: 7 }, (_, i) => custodyKeyForDate(s, addDays(s.anchor_date, i)))).toEqual(weekly);
  });

  it("keeps 2-2-5-5's weekdays fixed across the two weeks", () => {
    // The property the name promises and the only reason the anchor hint
    // exists: Monday to Thursday belong to the same parent in both weeks.
    const cycle = preset("two_two_five_five").cycle;
    expect(cycle.slice(0, 4)).toEqual(cycle.slice(7, 11));
  });

  it("runs 3-4-4-3 as three, four, four, three", () => {
    const cycle = preset("three_four_four_three").cycle;
    const runs = cycle.join("").match(/a+|b+/g).map((run) => run.length);
    expect(runs).toEqual([3, 4, 4, 3]);
  });

  it("names a cycle by its shape, whichever day it starts on", () => {
    // The anchor decides where counting starts; the NAME is a fact about the
    // fortnight's shape, so a parent who entered the same pattern from their
    // own starting day entered 2-2-5-5 and should be told so.
    const cycle = preset("two_two_five_five").cycle;
    for (let start = 0; start < cycle.length; start += 1) {
      expect(nameForCycle(rotate(cycle, start)), `rotated ${start}`).toBe("2-2-5-5 rotation");
    }
  });

  it("names a cycle by its shape, whichever parent is 'a'", () => {
    expect(nameForCycle(swap(preset("three_four_four_three").cycle))).toBe("3-4-4-3 rotation");
  });

  it("names the enum patterns' shapes too, so a hand-typed one is recognised", () => {
    // A custom cycle a parent typed out by hand that happens to BE 2-2-3 has
    // always been 2-2-3; it just had no way of saying so.
    expect(nameForCycle(compileCycle("two_two_three"))).toBe("2-2-3 rotation");
    expect(nameForCycle(compileCycle("alternating_weeks"))).toBe("Alternating weeks");
    expect(nameForCycle(compileCycle("alternating_weekends"), "2026-03-02")).toBe("Alternating weekends (Fri–Sun)");
  });

  it("gives every named shape a DIFFERENT canonical form", () => {
    // Two names for one shape would make the label a coin toss. Rotation and
    // parent-swap invariance is what makes this worth asserting rather than
    // obvious: it is a much coarser equality than array identity.
    const named = [
      compileCycle("alternating_weeks"),
      compileCycle("two_two_three"),
      compileCycle("alternating_weekends"),
      ...CYCLE_PRESETS.map((p) => p.cycle),
    ];
    expect(named).toHaveLength(8);
    // Against one Monday anchor, so the weekday-specific shapes are nameable
    // at all — their names are a function of the anchor now.
    const names = named.map((cycle) => nameForCycle(cycle, "2026-03-02"));
    expect(new Set(names).size).toBe(named.length);
    expect(names.every((n) => n !== null)).toBe(true);
  });

  it("names nothing it does not recognise, rather than inventing one", () => {
    // Null is the common answer, and the right failure direction: a label on a
    // countersigned document must never claim more than the array says.
    for (const cycle of [[], ["a"], ["a", "b", "a"], ["a", "a", "b"], null, "not json", ["x", "y"]]) {
      expect(nameForCycle(cycle), JSON.stringify(cycle)).toBeNull();
    }
    // A fortnight that is 7/7 but is not one of the named shapes.
    expect(nameForCycle(["a", "b", "a", "b", "a", "b", "a", "b", "a", "b", "a", "b", "a", "b"])).toBeNull();
  });

  it("accepts a stored cycle in either form, because that is how rows arrive", () => {
    const cycle = preset("two_two_five_five").cycle;
    expect(nameForCycle(JSON.stringify(cycle))).toBe("2-2-5-5 rotation");
    expect(presetForCycle(JSON.stringify(cycle))?.key).toBe("two_two_five_five");
  });

  it("resolves a cycle back to its preset, and only to a preset", () => {
    expect(presetForCycle(preset("three_four_four_three").cycle)?.key).toBe("three_four_four_three");
    // The enum patterns are named but are not presets: the picker only exists
    // inside the custom branch, so offering them there would be two controls
    // setting the same thing.
    expect(presetForCycle(compileCycle("two_two_three"))).toBeNull();
    expect(presetForCycle([])).toBeNull();
  });

  it("gives a recognised cycle its own anchor advice, and anything else the generic line", () => {
    expect(cycleAnchorHint(preset("two_two_five_five").cycle)).toBe(preset("two_two_five_five").hint);
    expect(cycleAnchorHint(["a", "b"])).toMatch(/^The first day of the cycle/);
    expect(cycleAnchorHint([])).toMatch(/^The first day of the cycle/);
  });

  it("changes nothing about how a schedule actually resolves", () => {
    // The point of presets-over-custom: the stored row, and therefore the
    // hub's projection, is identical to what a new enum value would have
    // written. Naming is a label; the engine runs the array.
    const cycle = preset("two_two_five_five").cycle;
    const s = schedule({ pattern: "custom", cycle: JSON.stringify(cycle), cycle_length: 14 });
    expect(Array.from({ length: 14 }, (_, i) => custodyKeyForDate(s, addDays(s.anchor_date, i)))).toEqual(cycle);
    // And it wraps into the next fortnight unchanged.
    expect(custodyKeyForDate(s, addDays(s.anchor_date, 14))).toBe(cycle[0]);
  });
});

describe("a weekday-named pattern and its anchor", () => {
  const preset = (key) => CYCLE_PRESETS.find((p) => p.key === key);
  const rotate = (cycle, n) => cycle.slice(n).concat(cycle.slice(0, n));
  const swap = (cycle) => cycle.map((d) => (d === "a" ? "b" : "a"));
  // 2026-03-02 is a Monday; the rest of that week follows from it.
  const MONDAY = "2026-03-02";
  const TUESDAY = "2026-03-03";
  const THURSDAY = "2026-03-05";

  it("knows which weekday a date is", () => {
    expect(weekdayOf(MONDAY)).toBe(1);
    expect(weekdayOf(TUESDAY)).toBe(2);
    expect(weekdayOf("2026-03-01")).toBe(0);
  });

  it("works the weekday name out from the anchor instead of asserting it", () => {
    // THE BUG, in one assertion. The array places nights by POSITION; the
    // fifth and sixth nights are Friday and Saturday only if day 1 is a
    // Monday. Anchored to a Tuesday the very same array is a Saturday-Sunday
    // arrangement, and it says so rather than carrying a Friday name into a
    // document both parents sign.
    const eow = preset("every_other_weekend").cycle;
    expect(nameForCycle(eow, MONDAY)).toBe("Every other weekend (Fri–Sat)");
    expect(nameForCycle(eow, TUESDAY)).toBe("Every other weekend (Sat–Sun)");
  });

  it("names a historical alternating_weekends row by the nights it actually has", () => {
    // The enum pattern had a hard-coded "(Fri–Sun)" that no anchor could
    // change, so every row ever signed against another anchor was mislabelled
    // and no new validation could reach back and repair it.
    const alt = compileCycle("alternating_weekends");
    expect(nameForCycle(alt, MONDAY)).toBe("Alternating weekends (Fri–Sun)");
    // Monday-first ordering, so the stray Monday night leads rather than trails.
    expect(nameForCycle(alt, TUESDAY)).toBe("Alternating weekends (Mon, Sat–Sun)");
  });

  it("lets a rotation and an anchor cancel out", () => {
    // Rotating the array by a day and moving the anchor by a day is the same
    // schedule. Naming from the anchor gets that right; matching on
    // orientation alone refused to name it at all.
    const eow = preset("every_other_weekend").cycle;
    expect(nameForCycle(rotate(eow, 1), TUESDAY)).toBe("Every other weekend (Fri–Sat)");
    // And a parent swap never changes the name, which says no parent.
    expect(nameForCycle(swap(eow), MONDAY)).toBe("Every other weekend (Fri–Sat)");
  });

  it("declines to call Monday and Tuesday a weekend", () => {
    // A weekend name has to be earned. With no weekend night in it the shape
    // falls back to the caller's "Custom N-day cycle" instead.
    expect(nameForCycle(preset("every_other_weekend").cycle, THURSDAY)).toBeNull();
    // Nor is there anything to reckon from without an anchor.
    expect(nameForCycle(preset("every_other_weekend").cycle)).toBeNull();
    expect(nameForCycle(preset("every_other_weekend").cycle, "not-a-date")).toBeNull();
  });

  it("leaves the weekday-NEUTRAL names alone, anchor or no anchor", () => {
    const cycle = preset("two_two_five_five").cycle;
    for (const anchor of [MONDAY, TUESDAY, THURSDAY, undefined]) {
      expect(nameForCycle(cycle, anchor), String(anchor)).toBe("2-2-5-5 rotation");
    }
    for (let start = 0; start < cycle.length; start += 1) {
      expect(nameForCycle(rotate(cycle, start), MONDAY), `rotated ${start}`).toBe("2-2-5-5 rotation");
    }
  });

  it("reads the visiting parent's weekdays off the cycle", () => {
    const eow = preset("every_other_weekend").cycle;
    expect(visitingWeekdays(eow, MONDAY)).toEqual([5, 6]);
    expect(visitingWeekdays(eow, TUESDAY)).toEqual([6, 0]);
    // The midweek night joins them, deduped across the fortnight.
    expect(visitingWeekdays(preset("every_other_weekend_midweek").cycle, MONDAY)).toEqual([3, 5, 6]);
    // An even split has no visiting parent, so there is nothing to describe.
    expect(visitingWeekdays(preset("two_two_five_five").cycle, MONDAY)).toBeNull();
    expect(visitingWeekdays([], MONDAY)).toBeNull();
    expect(visitingWeekdays(eow, "")).toBeNull();
  });

  it("collapses weekdays into runs, with the week starting on Monday", () => {
    // Monday-first ordering is what makes Saturday and Sunday adjacent; on a
    // Sunday-first week they are the two ends and a weekend reads as two runs.
    expect(formatWeekdaySpan([5, 6])).toBe("Fri–Sat");
    expect(formatWeekdaySpan([6, 0])).toBe("Sat–Sun");
    expect(formatWeekdaySpan([5, 6, 0])).toBe("Fri–Sun");
    expect(formatWeekdaySpan([3, 5, 6])).toBe("Wed, Fri–Sat");
    expect(formatWeekdaySpan([1])).toBe("Mon");
  });

  it("matches a preset only in its own orientation AND its own parents", () => {
    // presetForCycle drives the picker and the anchor hint, and every hint
    // names a block by the parent who opens it. A swapped array opens Parent
    // B's block, so handing it "Parent A's two-day block" is simply wrong; a
    // rotated one has day 1 somewhere else entirely.
    const cycle = preset("two_two_five_five").cycle;
    expect(presetForCycle(cycle)?.key).toBe("two_two_five_five");
    expect(presetForCycle(swap(cycle))).toBeNull();
    expect(presetForCycle(rotate(cycle, 1))).toBeNull();
    expect(cycleAnchorHint(swap(cycle))).toMatch(/^The first day of the cycle/);
    expect(cycleAnchorHint(cycle)).toBe(preset("two_two_five_five").hint);
  });

  it("proposes whatever the parents agreed, including an unusual anchor", () => {
    // A Saturday-Sunday rotation is a real arrangement. An earlier attempt at
    // this refused it because the array resembled a preset, which blocked a
    // legitimate schedule and told the parents to "enter the cycle yourself" —
    // the same array they had just entered.
    const cycle = preset("every_other_weekend").cycle;
    const draft = (anchor) => ({
      child_id: "kid-1", parent_a_id: PA, parent_b_id: PB, pattern: "custom",
      cycle: JSON.stringify(cycle), cycle_length: 14, anchor_date: anchor, base_version_id: null,
    });
    expect(draftSendBlocker(draft(TUESDAY), null, "UTC")).toBeNull();
    expect(draftSendBlocker(draft(MONDAY), null, "UTC")).toBeNull();
  });

  it("proves the nights really do move, which is what the name now tracks", () => {
    const cycle = preset("every_other_weekend").cycle;
    const nightsFrom = (anchor) => {
      const s = schedule({ pattern: "custom", cycle: JSON.stringify(cycle), cycle_length: 14, anchor_date: anchor });
      return cycle
        .map((_, i) => i)
        .filter((i) => custodyKeyForDate(s, addDays(anchor, i)) === "b")
        .map((i) => weekdayOf(addDays(anchor, i)));
    };
    expect(nightsFrom(MONDAY)).toEqual([5, 6]);
    expect(nightsFrom(TUESDAY)).toEqual([6, 0]);
    // And the label agrees with the nights in both cases — the invariant.
    expect(nameForCycle(cycle, MONDAY)).toContain(formatWeekdaySpan(nightsFrom(MONDAY)));
    expect(nameForCycle(cycle, TUESDAY)).toContain(formatWeekdaySpan(nightsFrom(TUESDAY)));
  });
});

describe("unknown pattern / bad config", () => {
  it("returns null key and null parent", () => {
    const s = schedule({ pattern: "nope" });
    expect(custodyKeyForDate(s, s.anchor_date)).toBeNull();
    expect(baseParentForDate(s, s.anchor_date)).toBeNull();
  });
});

describe("overrides", () => {
  const s = schedule();
  it("an override wins over the base rotation within its range", () => {
    const overrides = [
      { id: "ov1", child_id: "kid-1", start_date: "2026-01-05", end_date: "2026-01-06",
        parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB] },
    ];
    // day 0 base is A, override flips to B
    expect(effectiveForDate(s, overrides, "2026-01-05")).toMatchObject({ parent_id: PB, source: "override" });
    // day 2 is outside the override → base A
    expect(effectiveForDate(s, overrides, "2026-01-07")).toMatchObject({ parent_id: PA, source: "schedule" });
  });
  it("ignores overrides for other children", () => {
    const overrides = [
      { id: "ov1", child_id: "OTHER", start_date: "2026-01-05", end_date: "2026-01-06",
        parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB] },
    ];
    expect(effectiveForDate(s, overrides, "2026-01-05")).toMatchObject({ parent_id: PA, source: "schedule" });
  });
  it("the latest-created override wins when ranges overlap", () => {
    const overrides = [
      { id: "old", child_id: "kid-1", start_date: "2026-01-05", end_date: "2026-01-10",
        parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB] },
      { id: "new", child_id: "kid-1", start_date: "2026-01-06", end_date: "2026-01-07",
        parent_id: PA, created_at: "2026-01-02T00:00:00Z", signers: [PA, PB] },
    ];
    expect(effectiveForDate(s, overrides, "2026-01-06")).toMatchObject({ parent_id: PA, override_id: "new" });
    expect(effectiveForDate(s, overrides, "2026-01-08")).toMatchObject({ parent_id: PB, override_id: "old" });
  });
});

describe("effectiveForDate precedence", () => {
  const WEEKS = JSON.stringify([...Array(7).fill("a"), ...Array(7).fill("b")]);
  const sch = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", pattern: "alternating_weeks", cycle: WEEKS, cycle_length: 14, anchor_date: "2026-03-02" };
  const july4 = { id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: "a" };
  const holiday = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: JSON.stringify([july4]) };
  const ov = (id, parent_id, created_at, over = {}) => ({
    id, child_id: "kid", start_date: "2026-07-03", end_date: "2026-07-05", parent_id, created_at, signers: ["mom", "dad"], ...over,
  });

  it("resolves override over holiday over the rotation, each exactly", () => {
    // 2026-07-04 is a "b" (dad) day in the rotation; the holiday gives it to mom.
    expect(effectiveForDate(sch, [], "2026-07-04")).toEqual({ parent_id: "dad", source: "schedule" });
    expect(effectiveForDate(sch, [], "2026-07-04", holiday))
      .toEqual({ parent_id: "mom", source: "holiday", label: "Independence Day" });
    expect(effectiveForDate(sch, [ov("s1", "dad", "2026-06-01T00:00:00Z")], "2026-07-04", holiday))
      .toEqual({ parent_id: "dad", source: "override", override_id: "s1" });
    // The day after the holiday, still inside the override: override, not holiday.
    expect(effectiveForDate(sch, [ov("s1", "mom", "2026-06-01T00:00:00Z")], "2026-07-05", holiday))
      .toEqual({ parent_id: "mom", source: "override", override_id: "s1" });
  });

  it("falls through to the holiday, then the rotation, when no override covers the day", () => {
    const elsewhere = [ov("s1", "dad", "2026-06-01T00:00:00Z", { start_date: "2026-08-01", end_date: "2026-08-02" })];
    expect(effectiveForDate(sch, elsewhere, "2026-07-04", holiday))
      .toEqual({ parent_id: "mom", source: "holiday", label: "Independence Day" });
    expect(effectiveForDate(sch, elsewhere, "2026-07-05", holiday)).toEqual({ parent_id: "dad", source: "schedule" });
    expect(effectiveForDate(sch, null, "2026-07-04", holiday))
      .toEqual({ parent_id: "mom", source: "holiday", label: "Independence Day" });
    expect(effectiveForDate(sch, undefined, "2026-07-05")).toEqual({ parent_id: "dad", source: "schedule" });
  });

  it("the newest override wins whichever order the rows arrive in", () => {
    const older = ov("old", "mom", "2026-06-01T00:00:00Z");
    const newer = ov("new", "dad", "2026-06-02T00:00:00Z");
    expect(effectiveForDate(sch, [older, newer], "2026-07-04", holiday))
      .toEqual({ parent_id: "dad", source: "override", override_id: "new" });
    expect(effectiveForDate(sch, [newer, older], "2026-07-04", holiday))
      .toEqual({ parent_id: "dad", source: "override", override_id: "new" });
  });

  it("keeps the first of two overrides created at the same instant", () => {
    const first = ov("first", "mom", "2026-06-01T00:00:00Z");
    const second = ov("second", "dad", "2026-06-01T00:00:00Z");
    expect(effectiveForDate(sch, [first, second], "2026-07-04").override_id).toBe("first");
    expect(effectiveForDate(sch, [second, first], "2026-07-04").override_id).toBe("second");
  });

  it("applies a holiday schedule only to the child it was agreed for", () => {
    expect(effectiveForDate(sch, [], "2026-07-04", { ...holiday, child_id: "sibling" }))
      .toEqual({ parent_id: "dad", source: "schedule" });
    expect(effectiveForDate({ ...sch, child_id: "sibling" }, [], "2026-07-04", holiday))
      .toEqual({ parent_id: "dad", source: "schedule" });
  });

  it("resolves nobody outside the version's effective window, override or not", () => {
    const ended = { ...sch, effective_to: "2026-07-01" };
    expect(effectiveForDate(ended, [ov("s1", "dad", "t")], "2026-07-04", holiday))
      .toEqual({ parent_id: null, source: "schedule" });
  });
});

describe("what may move a day on the grid", () => {
  // The hub's rule (exceptionBinds and recurringBinds in cycle-projection.ts).
  // The grid works out today onward itself, so it has to agree.
  const weeks = [..."aaaaaaabbbbbbb"];
  const schedule = {
    child_id: "kid", parent_a_id: "A", parent_b_id: "B", cycle: weeks, cycle_length: 14, anchor_date: "2026-11-23",
    household_a_agreed: 1, household_b_agreed: 1,
  };
  const locked = (over = {}) => ({
    id: "s", status: "locked", child_id: "kid", start_date: "2026-11-30", end_date: "2099-01-01",
    requester_id: "A", responder_id: "B", to_parent_id: "A", locked_at: "2026-11-01", ...over,
  });
  const on = (swaps, sch = schedule) => effectiveForDate(sch, lockedSwapOverrides(swaps), "2026-12-01");

  it("counts a swap both parents signed, for either of them", () => {
    expect(on([locked()])).toMatchObject({ parent_id: "A", source: "override" });
    expect(on([locked({ requester_id: "B", responder_id: "A" })])).toMatchObject({ parent_id: "A", source: "override" });
  });

  it("ignores one another adult signed, one for somebody else, and one with a parent missing", () => {
    expect(on([locked({ responder_id: "Step" })])).toMatchObject({ parent_id: "B", source: "schedule" });
    expect(on([locked({ to_parent_id: "Step" })])).toMatchObject({ parent_id: "B", source: "schedule" });
    expect(on([locked()], { ...schedule, parent_b_id: null }).source).toBe("schedule");
  });

  it("does not let a later one that does not count hide one that does", () => {
    expect(on([locked(), locked({ id: "late", responder_id: "Step", to_parent_id: "Step", locked_at: "2026-11-20" })]))
      .toMatchObject({ parent_id: "A", override_id: "s" });
  });

  it("holds back a holiday schedule one parent signed once both have signed the schedule", () => {
    const rule = { id: "all", label: "All year", kind: "range", start: { month: 1, day: 1 }, end: { month: 12, day: 31 }, even_years: "a", odd_years: "a" };
    const holiday = { child_id: "kid", parent_a_id: "A", parent_b_id: "B", rules: [rule], household_a_agreed: 1, household_b_agreed: 0 };
    const source = (sch, hol) => effectiveForDate(sch, [], "2026-12-01", hol).source;
    const alone = { ...schedule, household_b_agreed: 0 };
    expect(source(schedule, holiday)).toBe("schedule");
    expect(source(schedule, { ...holiday, household_b_agreed: 1 })).toBe("holiday");
    expect(source(alone, holiday)).toBe("holiday");
    expect(holidayApplies(schedule, holiday)).toBe(false);
    expect(holidayApplies(alone, holiday)).toBe(true);
  });

  it("asks for these parents' signatures, not any two", () => {
    // A seat can change hands: what its last holder signed, the new one did not.
    const seats = (household_a_id, household_b_id) => ({ household_a_id, household_b_id, household_a_agreed: 1, household_b_agreed: 1 });
    expect(holidayApplies(seats("hA", "hB"), seats("hB", "hA"))).toBe(true);
    expect(holidayApplies(seats("hA", "hB"), seats("hA", "hOther"))).toBe(false);
    expect(mergeHolidayVersion({ id: "h" }, { status: "agreed", ...seats("hA", "hB") })).toMatchObject(seats("hA", "hB"));
    expect(mergeScheduleVersion({ id: "v" }, { status: "agreed", ...seats("hA", "hB") })).toMatchObject(seats("hA", "hB"));
  });

  it("keeps each holiday with its own parent when the schedule's parents change", () => {
    const rules = [{ id: "x", even_years: "a", odd_years: "b" }, { id: "y", even_years: null, odd_years: "a" }];
    // Was a = B and b = Grandma; the schedule now has a = A and b = B.
    expect(retagHolidayRules(rules, ["B", "Grandma"], ["A", "B"])).toEqual([
      { id: "x", even_years: "b", odd_years: null }, { id: "y", even_years: null, odd_years: "b" },
    ]);
    expect(retagHolidayRules(rules, ["A", "B"], ["A", "B"])).toEqual(rules);
  });
});

describe("lockedSwapOverrides", () => {
  const swap = (over = {}) => ({
    id: "sw-1", child_id: "kid-1", start_date: "2026-01-05", end_date: "2026-01-06",
    requester_id: PA, responder_id: PB, to_parent_id: PB, status: "locked", locked_at: "2026-01-02T00:00:00Z", ...over,
  });

  it("a locked swap is the only thing that moves a day off the rotation", () => {
    const s = schedule();
    const derived = lockedSwapOverrides([
      swap(),
      swap({ id: "sw-2", status: "pending", locked_at: null }),
      swap({ id: "sw-3", status: "declined" }),
      swap({ id: "sw-4", status: "cancelled" }),
    ]);
    expect(derived.map((o) => o.id)).toEqual(["sw-1"]);
    expect(effectiveForDate(s, derived, "2026-01-05"))
      .toMatchObject({ parent_id: PB, source: "override", override_id: "sw-1" });
    expect(effectiveForDate(s, derived, "2026-01-07"))
      .toMatchObject({ parent_id: PA, source: "schedule" });
  });

  it("a locked row with no snapshot terms produces nothing, not a wrong day", () => {
    // A row tampered term-less (or locked before the snapshot existed) must
    // fall back to the base rotation rather than invent an exception.
    expect(lockedSwapOverrides([swap({ start_date: null })])).toEqual([]);
    expect(lockedSwapOverrides([swap({ to_parent_id: null })])).toEqual([]);
    expect(lockedSwapOverrides([swap({ child_id: null })])).toEqual([]);
  });

  it("of two locked swaps covering the same day, the later countersign wins", () => {
    const s = schedule();
    const derived = lockedSwapOverrides([
      swap({ id: "first", end_date: "2026-01-10", locked_at: "2026-01-01T00:00:00Z" }),
      swap({ id: "second", start_date: "2026-01-06", end_date: "2026-01-07",
             to_parent_id: PA, locked_at: "2026-01-02T00:00:00Z" }),
    ]);
    expect(effectiveForDate(s, derived, "2026-01-06")).toMatchObject({ parent_id: PA, override_id: "second" });
    expect(effectiveForDate(s, derived, "2026-01-08")).toMatchObject({ parent_id: PB, override_id: "first" });
  });
});

describe("mergeSwapRecord", () => {
  const request = {
    id: "sw-1", requester_id: PA, responder_id: PB,
    child_id: "mutable-kid", start_date: "2026-02-01", end_date: "2026-02-02",
    to_parent_id: PA, note: "mutable", status: "cancelled",
    created_at: "2026-01-01T00:00:00Z",
  };
  const agreement = {
    id: "sw-1", requester_id: PA, responder_id: PB, status: "locked",
    child_id: "frozen-kid", start_date: "2026-03-01", end_date: "2026-03-02",
    to_parent_id: PB, note: "frozen", locked_at: "2026-01-03T00:00:00Z",
    requester_agreed: 1, responder_agreed: 1,
  };

  it("uses only frozen agreement terms after lock", () => {
    expect(mergeSwapRecord(request, agreement)).toMatchObject({
      status: "locked", child_id: "frozen-kid", start_date: "2026-03-01",
      end_date: "2026-03-02", to_parent_id: PB, note: "frozen",
    });
  });

  it("keeps a locked agreement when its request was deleted", () => {
    expect(mergeSwapRecord({ id: "sw-1" }, agreement)).toMatchObject({
      id: "sw-1", status: "locked", child_id: "frozen-kid",
      requester_id: PA, responder_id: PB,
    });
  });

  it("does not fall back to mutable terms for an incomplete snapshot", () => {
    expect(mergeSwapRecord(request, { ...agreement, child_id: null }).child_id).toBeNull();
  });

  it("shows the first party's frozen terms while the agreement is still pending", () => {
    const pending = { ...agreement, status: "pending", responder_agreed: 0, locked_at: null };
    expect(mergeSwapRecord({ ...request, status: "pending" }, pending)).toMatchObject({
      status: "pending", child_id: "frozen-kid", start_date: "2026-03-01",
      end_date: "2026-03-02", to_parent_id: PB, note: "frozen",
    });
  });

  it("lets either party recover when their durable agreement flag is missing", () => {
    const pending = { ...request, status: "pending", requester_agreed: 0, responder_agreed: 0 };
    expect(canMemberAgreeToSwap(pending, PA)).toBe(true);
    expect(canMemberAgreeToSwap(pending, PB)).toBe(true);
    expect(canMemberAgreeToSwap({ ...pending, requester_agreed: 1 }, PA)).toBe(false);
    expect(canMemberAgreeToSwap({ ...pending, status: "cancelled" }, PB)).toBe(false);
  });

  it("treats the endpoint-only terminal status as authoritative", () => {
    expect(mergeSwapRecord(
      { ...request, status: "pending" },
      { ...agreement, status: "declined", responder_agreed: 0, locked_at: null },
    ).status).toBe("declined");
  });

  it("keeps frozen terms after cancellation clears the last consent flag", () => {
    expect(mergeSwapRecord(
      { ...request, child_id: "tampered-kid", start_date: "2026-04-01" },
      {
        ...agreement, status: "cancelled", requester_agreed: 0,
        responder_agreed: 0, locked_at: null,
      },
    )).toMatchObject({
      status: "cancelled", child_id: "frozen-kid", start_date: "2026-03-01",
      end_date: "2026-03-02", to_parent_id: PB, note: "frozen",
    });
  });

  it("renders a cancelled agreement snapshot after its request was deleted", () => {
    expect(mergeSwapRecord(
      { id: "sw-1" },
      {
        ...agreement, status: "cancelled", requester_agreed: 0,
        responder_agreed: 0, locked_at: null,
      },
    )).toMatchObject({
      status: "cancelled", child_id: "frozen-kid", start_date: "2026-03-01",
      end_date: "2026-03-02", to_parent_id: PB,
    });
  });
});

describe("mergeSwapRecord field by field", () => {
  const request = {
    id: "sw-1", requester_id: "req-row", responder_id: "resp-row",
    child_id: "mutable-kid", start_date: "2026-02-01", end_date: "2026-02-02",
    to_parent_id: PA, note: "mutable", status: "pending",
    created_at: "2026-01-01T00:00:00Z",
  };
  const snapshot = {
    child_id: "frozen-kid", start_date: "2026-03-01", end_date: "2026-03-02", to_parent_id: PB, note: "frozen",
  };

  it("shows the request as-is when there is no agreement row yet", () => {
    expect(mergeSwapRecord(request, undefined)).toEqual({
      ...request, status: "pending", requester_agreed: 0, responder_agreed: 0, locked_at: null,
    });
    expect(mergeSwapRecord(request, null)).toEqual({
      ...request, status: "pending", requester_agreed: 0, responder_agreed: 0, locked_at: null,
    });
  });

  it("takes declined and cancelled from the request when the agreement is silent, and nothing else", () => {
    expect(mergeSwapRecord({ ...request, status: "declined" }).status).toBe("declined");
    expect(mergeSwapRecord({ ...request, status: "cancelled" }).status).toBe("cancelled");
    expect(mergeSwapRecord({ ...request, status: "locked" }).status).toBe("pending");
    expect(mergeSwapRecord({ ...request, status: "accepted" }).status).toBe("pending");
    expect(mergeSwapRecord({ ...request, status: "declined" }, { status: "pending" }).status).toBe("declined");
    // A locked agreement outranks whatever the request row says.
    expect(mergeSwapRecord({ ...request, status: "cancelled" }, { status: "locked" }).status).toBe("locked");
    expect(mergeSwapRecord({ ...request, status: "declined" }, { status: "cancelled" }).status).toBe("cancelled");
  });

  it("keeps the request's terms while a snapshot exists but nobody has agreed to it", () => {
    const merged = mergeSwapRecord(request, { ...snapshot, status: "pending", requester_agreed: 0, responder_agreed: 0 });
    expect(merged).toMatchObject({
      child_id: "mutable-kid", start_date: "2026-02-01", end_date: "2026-02-02", to_parent_id: PA, note: "mutable",
      status: "pending", requester_agreed: 0, responder_agreed: 0,
    });
  });

  it("binds the snapshot once either party has agreed", () => {
    for (const flags of [{ requester_agreed: 1, responder_agreed: 0 }, { requester_agreed: 0, responder_agreed: 1 }]) {
      expect(mergeSwapRecord(request, { ...snapshot, status: "pending", ...flags })).toMatchObject({
        ...snapshot, status: "pending", ...flags,
      });
    }
  });

  it("does not bind an agreement that carries no snapshot columns at all", () => {
    const bare = { status: "pending", requester_agreed: 1, responder_agreed: 0,
      child_id: null, start_date: null, end_date: null, to_parent_id: null, note: "ignored" };
    expect(mergeSwapRecord(request, bare)).toMatchObject({
      child_id: "mutable-kid", start_date: "2026-02-01", end_date: "2026-02-02", to_parent_id: PA, note: "mutable",
      requester_agreed: 1,
    });
    // A declined or cancelled agreement without a snapshot still has no terms to impose.
    expect(mergeSwapRecord(request, { status: "declined" })).toMatchObject({ child_id: "mutable-kid", status: "declined" });
  });

  it("binds a partial snapshot — one column is enough — with its gaps left empty", () => {
    const partial = { status: "pending", requester_agreed: 1, child_id: null, start_date: "2026-03-01", end_date: null, to_parent_id: null };
    const merged = mergeSwapRecord(request, partial);
    expect(merged.start_date).toBe("2026-03-01");
    expect(merged.child_id).toBeNull();
    expect(merged.end_date).toBeNull();
    expect(merged.to_parent_id).toBeNull();
    expect(merged.note).toBeUndefined();
  });

  it("prefers the agreement's party ids and falls back to the request's", () => {
    expect(mergeSwapRecord(request, { requester_id: PA, responder_id: PB })).toMatchObject({ requester_id: PA, responder_id: PB });
    expect(mergeSwapRecord(request, { status: "pending" })).toMatchObject({ requester_id: "req-row", responder_id: "resp-row" });
  });

  it("dates the record from the request, then the lock, then the last update", () => {
    const ag = { status: "locked", locked_at: "2026-01-03T00:00:00Z", updated_at: "2026-01-04T00:00:00Z" };
    expect(mergeSwapRecord(request, ag).created_at).toBe("2026-01-01T00:00:00Z");
    expect(mergeSwapRecord({ id: "sw-1" }, ag).created_at).toBe("2026-01-03T00:00:00Z");
    expect(mergeSwapRecord({ id: "sw-1" }, { ...ag, locked_at: null }).created_at).toBe("2026-01-04T00:00:00Z");
    expect(mergeSwapRecord({ id: "sw-1" }, { status: "pending" }).created_at).toBeNull();
    expect(mergeSwapRecord({ id: "sw-1" }).created_at).toBeNull();
  });

  it("normalises the consent flags to 1/0 and carries locked_at", () => {
    const merged = mergeSwapRecord(request, { ...snapshot, status: "locked", requester_agreed: true, responder_agreed: "1", locked_at: "2026-01-03T00:00:00Z" });
    expect(merged.requester_agreed).toBe(1);
    expect(merged.responder_agreed).toBe(1);
    expect(merged.locked_at).toBe("2026-01-03T00:00:00Z");
    expect(mergeSwapRecord(request, { status: "pending" }).locked_at).toBeNull();
  });
});

describe("canMemberAgreeToSwap", () => {
  const pending = { status: "pending", requester_id: PA, responder_id: PB, requester_agreed: 1, responder_agreed: 0 };
  it("lets only the party whose flag is missing agree", () => {
    expect(canMemberAgreeToSwap(pending, PA)).toBe(false);
    expect(canMemberAgreeToSwap(pending, PB)).toBe(true);
    expect(canMemberAgreeToSwap({ ...pending, requester_agreed: 0, responder_agreed: 1 }, PA)).toBe(true);
    expect(canMemberAgreeToSwap({ ...pending, requester_agreed: 0, responder_agreed: 1 }, PB)).toBe(false);
  });
  it("refuses a stranger, a missing swap and a missing member", () => {
    expect(canMemberAgreeToSwap({ ...pending, requester_agreed: 0 }, "stranger")).toBe(false);
    expect(canMemberAgreeToSwap(null, PA)).toBe(false);
    expect(canMemberAgreeToSwap(undefined, PB)).toBe(false);
    expect(canMemberAgreeToSwap(pending, "")).toBe(false);
    expect(canMemberAgreeToSwap(pending, null)).toBe(false);
    expect(canMemberAgreeToSwap({ ...pending, status: "locked" }, PB)).toBe(false);
  });
});

describe("assignmentsForRange", () => {
  it("produces one entry per day, inclusive of both ends", () => {
    const s = schedule();
    const rows = assignmentsForRange(s, [], "2026-01-05", "2026-01-11");
    expect(rows).toHaveLength(7);
    expect(rows[0]).toMatchObject({ date: "2026-01-05", parent_id: PA });
    expect(rows[6]).toMatchObject({ date: "2026-01-11", parent_id: PA });
  });
});

describe("mergeBlocks", () => {
  it("collapses consecutive same-parent days", () => {
    const s = schedule();
    const rows = assignmentsForRange(s, [], "2026-01-05", "2026-01-18"); // two full weeks
    const blocks = mergeBlocks(rows);
    expect(blocks).toEqual([
      { start: "2026-01-05", end: "2026-01-11", parent_id: PA },
      { start: "2026-01-12", end: "2026-01-18", parent_id: PB },
    ]);
  });
  it("splits a block where an override interrupts it", () => {
    const s = schedule();
    const overrides = [
      { id: "ov", child_id: "kid-1", start_date: "2026-01-07", end_date: "2026-01-07",
        parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB] },
    ];
    const blocks = mergeBlocks(assignmentsForRange(s, overrides, "2026-01-05", "2026-01-11"));
    expect(blocks).toEqual([
      { start: "2026-01-05", end: "2026-01-06", parent_id: PA },
      { start: "2026-01-07", end: "2026-01-07", parent_id: PB },
      { start: "2026-01-08", end: "2026-01-11", parent_id: PA },
    ]);
  });
});

describe("buildCalendarEvents", () => {
  const s = schedule();
  const names = { [PA]: "Dad", [PB]: "Mom", "kid-1": "Sam" };
  const opts = {
    startDate: "2026-01-05",
    endDate: "2026-01-18",
    childName: (id) => names[id] ?? id,
    parentName: (id) => names[id] ?? id,
  };
  it("emits all-day blocks with exclusive end and a readable title", () => {
    const events = buildCalendarEvents([s], [], opts);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      title: "Sam with Dad",
      start: "2026-01-05",
      end: "2026-01-12", // exclusive: day after 2026-01-11
      all_day: true,
      source_label: "Co-Parenting",
    });
    expect(events[1]).toMatchObject({ title: "Sam with Mom", start: "2026-01-12", end: "2026-01-19" });
  });
  it("skips inactive schedules", () => {
    expect(buildCalendarEvents([schedule({ status: "archived" })], [], opts)).toEqual([]);
  });
  it("covers multiple children independently", () => {
    const s2 = schedule({ id: "sch-2", child_id: "kid-2", pattern: "two_two_three" });
    const events = buildCalendarEvents([s, s2], [], {
      ...opts,
      childName: (id) => (id === "kid-2" ? "Max" : names[id] ?? id),
    });
    expect(events.some((e) => e.title.startsWith("Max"))).toBe(true);
    expect(events.some((e) => e.title.startsWith("Sam"))).toBe(true);
  });
});

describe("soleCoParentCandidate", () => {
  const adult = (id, over = {}) => ({ id, name: id, role: "adult", hasLogin: true, ...over });

  it("picks the only other adult", () => {
    expect(soleCoParentCandidate([adult("me"), adult("them")], "me")?.id).toBe("them");
  });

  it("declines to guess once a third adult is present", () => {
    // A new spouse in the space. Picking wrong here would send a custody swap
    // request to the wrong person, so the user chooses explicitly.
    const roster = [adult("me"), adult("other-parent"), adult("stepparent")];
    expect(soleCoParentCandidate(roster, "me")).toBeNull();
  });

  it("ignores adults who have no login and so could never pair back", () => {
    const roster = [adult("me"), adult("them"), adult("placeholder", { hasLogin: false })];
    expect(soleCoParentCandidate(roster, "me")?.id).toBe("them");
  });

  it("treats a missing hasLogin as present, since the field is optional", () => {
    const roster = [adult("me"), { id: "them", name: "Them", role: "adult" }];
    expect(soleCoParentCandidate(roster, "me")?.id).toBe("them");
  });

  it("returns null when there is nobody else, or no caller", () => {
    expect(soleCoParentCandidate([adult("me")], "me")).toBeNull();
    expect(soleCoParentCandidate([adult("me"), adult("them")], undefined)).toBeNull();
    expect(soleCoParentCandidate(undefined, "me")).toBeNull();
  });
});

describe("private schedule drafts", () => {
  // A draft carries the same fields a proposal does, minus everything about a
  // second party — it has none until it is sent.
  const draft = (over = {}) => ({
    id: "draft-1",
    author_id: PA,
    child_id: "kid-1",
    parent_a_id: PA,
    parent_b_id: PB,
    pattern: "alternating_weeks",
    cycle: JSON.stringify(compileCycle("alternating_weeks")),
    cycle_length: 14,
    anchor_date: "2026-01-05",
    exchange_time: "17:00",
    timezone: "America/Denver",
    rationale: null,
    base_version_id: null,
    ...over,
  });

  describe("draftProposalTerms", () => {
    it("produces exactly the shape /api/propose-agreement takes", () => {
      expect(draftProposalTerms(draft(), "UTC")).toEqual({
        child_id: "kid-1",
        parent_a_id: PA,
        parent_b_id: PB,
        pattern: "alternating_weeks",
        cycle: JSON.stringify(compileCycle("alternating_weeks")),
        cycle_length: 14,
        anchor_date: "2026-01-05",
        exchange_time: "17:00",
        timezone: "America/Denver",
        effective_from: null,
        effective_to: null,
        rationale: null,
        base_version_id: null,
      });
    });

    it("falls back to the space timezone, so a draft never proposes a null zone", () => {
      expect(draftProposalTerms(draft({ timezone: null }), "America/Chicago").timezone)
        .toBe("America/Chicago");
    });

    it("refuses a half-finished draft instead of proposing the gaps", () => {
      // Saving an incomplete draft is the POINT of a draft. Turning one into a
      // proposal is what must not happen by accident.
      expect(draftProposalTerms(draft({ anchor_date: null }), "UTC")).toBeNull();
      expect(draftProposalTerms(draft({ pattern: null }), "UTC")).toBeNull();
      expect(draftProposalTerms(draft({ cycle: "[]", cycle_length: 0 }), "UTC")).toBeNull();
      expect(draftProposalTerms(draft({ timezone: null }), null)).toBeNull();
    });

    it("refuses a draft naming one person as both parents", () => {
      expect(draftProposalTerms(draft({ parent_b_id: PA }), "UTC")).toBeNull();
    });

    it("carries the COMPILED cycle, not the pattern name", () => {
      // What gets countersigned is the day-by-day array. If a draft stored only
      // the pattern name, a later release redefining that pattern would change
      // what a saved draft proposes, silently.
      const terms = draftProposalTerms(draft({ pattern: "two_two_three",
        cycle: JSON.stringify(compileCycle("two_two_three")) }), "UTC");
      expect(JSON.parse(terms.cycle)).toEqual(compileCycle("two_two_three"));
      expect(terms.cycle_length).toBe(compileCycle("two_two_three").length);
    });
  });

  describe("draftSendBlocker", () => {
    it("lets a complete first-schedule draft through", () => {
      expect(draftSendBlocker(draft(), null, "UTC")).toBeNull();
    });

    it("blocks a half-finished draft with something a person can act on", () => {
      expect(draftSendBlocker(draft({ anchor_date: null }), null, "UTC"))
        .toMatch(/missing something/i);
    });

    it("blocks a draft that would silently revert the other parent's change", () => {
      // Written against nothing; a version has since been countersigned. Sending
      // as-is proposes undoing it while looking like an ordinary edit.
      const agreed = schedule({ id: "ver-2", status: "agreed" });
      expect(draftSendBlocker(draft({ base_version_id: null }), agreed, "UTC"))
        .toMatch(/changed after you started/i);
    });

    it("blocks a draft whose base version is no longer the one in force", () => {
      const agreed = schedule({ id: "ver-3", status: "agreed" });
      expect(draftSendBlocker(draft({ base_version_id: "ver-1" }), agreed, "UTC"))
        .toMatch(/changed after you started/i);
    });

    it("lets a draft through once it is based on what is actually in force", () => {
      const agreed = schedule({ id: "ver-3", status: "agreed", pattern: "two_two_three" });
      expect(draftSendBlocker(
        draft({ base_version_id: "ver-3" }), agreed, "UTC",
      )).toBeNull();
    });

    it("refuses a draft identical to the schedule already in force", () => {
      // The other parent must never be asked to countersign a change that
      // changes nothing.
      const agreed = schedule({
        id: "ver-3", status: "agreed",
        cycle: JSON.stringify(compileCycle("alternating_weeks")), cycle_length: 14,
        exchange_time: "17:00", timezone: "America/Denver",
      });
      expect(draftSendBlocker(draft({ base_version_id: "ver-3" }), agreed, "UTC"))
        .toMatch(/nothing to propose/i);
    });

    it("says so plainly when there is no draft at all", () => {
      expect(draftSendBlocker(null, null, "UTC")).toBeTruthy();
    });
  });
});

describe("describeScheduleChange", () => {
  const before = schedule();

  it("returns null when nothing changed, so a no-op save stays silent", () => {
    expect(describeScheduleChange(before, { ...before })).toBeNull();
  });

  it("returns null for a brand-new schedule (no prior version)", () => {
    expect(describeScheduleChange(null, { ...before })).toBeNull();
  });

  it("names a single changed field", () => {
    expect(describeScheduleChange(before, { ...before, anchor_date: "2026-01-12" }))
      .toBe("the cycle start date");
  });

  it("joins several changes the way a person would", () => {
    expect(describeScheduleChange(before, {
      ...before, pattern: "two_two_three", anchor_date: "2026-01-12", exchange_time: "17:00",
    })).toBe("the rotation pattern, the cycle start date and the exchange time");
  });

  it("treats swapping the two parents as a change", () => {
    expect(describeScheduleChange(before, { ...before, parent_a_id: PB, parent_b_id: PA }))
      .toBe("which parent is Parent A and which parent is Parent B");
  });

  it("does not double-report a custom cycle via cycle_length", () => {
    // cycle_length is derived from cycle; listing both would say the same thing
    // twice on every custom-cycle edit.
    expect(describeScheduleChange(
      { ...before, cycle: '["a","b"]', cycle_length: 2 },
      { ...before, cycle: '["a","a","b"]', cycle_length: 3 },
    )).toBe("the custom cycle");
  });

  it("treats null and undefined as the same absent value", () => {
    expect(describeScheduleChange(
      { ...before, exchange_time: null },
      { ...before, exchange_time: undefined },
    )).toBeNull();
  });
});

describe("validateSwap", () => {
  const base = {
    requester_id: PA, responder_id: PB, child_id: "kid-1",
    start_date: "2026-07-10", end_date: "2026-07-12", to_parent_id: PA,
  };
  const today = "2026-07-04";
  it("accepts a well-formed future swap", () => {
    expect(validateSwap(base, today)).toEqual({ ok: true });
  });
  it("rejects a reversed date range", () => {
    expect(validateSwap({ ...base, start_date: "2026-07-12", end_date: "2026-07-10" }, today).ok).toBe(false);
  });
  it("rejects a start date in the past", () => {
    expect(validateSwap({ ...base, start_date: "2026-07-01", end_date: "2026-07-02" }, today).ok).toBe(false);
  });
  it("rejects a missing child or parent", () => {
    expect(validateSwap({ ...base, child_id: "" }, today).ok).toBe(false);
    expect(validateSwap({ ...base, to_parent_id: "" }, today).ok).toBe(false);
  });
  it("rejects same requester and responder", () => {
    expect(validateSwap({ ...base, responder_id: PA }, today).ok).toBe(false);
  });
  it("accepts a swap starting today and refuses one that started yesterday", () => {
    expect(validateSwap({ ...base, start_date: today, end_date: today }, today)).toEqual({ ok: true });
    expect(validateSwap({ ...base, start_date: "2026-07-03", end_date: "2026-07-05" }, today))
      .toEqual({ ok: false, error: "Swaps can only be proposed for future dates." });
  });
  it("accepts a one-day swap and refuses an end one day before the start", () => {
    expect(validateSwap({ ...base, start_date: "2026-07-10", end_date: "2026-07-10" }, today)).toEqual({ ok: true });
    expect(validateSwap({ ...base, start_date: "2026-07-10", end_date: "2026-07-09" }, today))
      .toEqual({ ok: false, error: "End date can't be before the start date." });
  });
  it("asks for a date range when either end is missing", () => {
    const err = { ok: false, error: "Pick a date range." };
    expect(validateSwap({ ...base, start_date: "" }, today)).toEqual(err);
    expect(validateSwap({ ...base, end_date: "" }, today)).toEqual(err);
    expect(validateSwap({ ...base, start_date: null, end_date: undefined }, today)).toEqual(err);
  });
  it("names the missing child and recipient", () => {
    expect(validateSwap({ ...base, child_id: "" }, today)).toEqual({ ok: false, error: "Pick a child." });
    expect(validateSwap({ ...base, to_parent_id: "" }, today)).toEqual({ ok: false, error: "Choose who should have the child." });
    expect(validateSwap({ ...base, responder_id: PA }, today)).toEqual({ ok: false, error: "The other parent must be a different person." });
  });
  it("skips the past-date check when no today is given", () => {
    expect(validateSwap({ ...base, start_date: "2020-01-01", end_date: "2020-01-02" }, null)).toEqual({ ok: true });
  });
});

describe("fmtExchangeTime", () => {
  it("renders 12-hour times with the right meridiem", () => {
    expect(fmtExchangeTime("17:00")).toBe("5:00 PM");
    expect(fmtExchangeTime("09:30")).toBe("9:30 AM");
    expect(fmtExchangeTime("00:15")).toBe("12:15 AM");
    expect(fmtExchangeTime("12:00")).toBe("12:00 PM");
  });
  it("returns '' for junk rather than throwing", () => {
    for (const bad of [null, undefined, "", "noon", "25:00", "10:99"]) {
      expect(fmtExchangeTime(bad)).toBe("");
    }
  });
});

describe("buildCustodyDays", () => {
  const names = { childName: () => "Sam", parentName: (id) => (id === PA ? "Dad" : "Mom") };
  const opts = (start, end) => ({ startDate: start, endDate: end, ...names });

  it("emits one row per day in the window, inclusive", () => {
    const rows = buildCustodyDays([schedule()], [], opts("2026-01-05", "2026-01-11"));
    expect(rows).toHaveLength(7);
    expect(rows[0].day).toBe("2026-01-05");
    expect(rows[6].day).toBe("2026-01-11");
  });

  it("resolves the day before the window so the first row's flag is real", () => {
    // Mid-block start: not a handoff, even though it opens the window.
    const mid = buildCustodyDays([schedule()], [], opts("2026-01-08", "2026-01-14"));
    expect(mid[0].is_transition).toBe(0);
    // A window that opens ON a rotation boundary must still report it — the
    // handoff really is today. This is what the seed day buys us: the flag
    // reflects the rotation, not where the caller happened to start reading.
    const onBoundary = buildCustodyDays([schedule()], [], opts("2026-01-12", "2026-01-14"));
    expect(onBoundary[0].is_transition).toBe(1);
    expect(onBoundary[0].from_parent_id).toBe(PA);
  });

  it("flags the day the custodial parent changes", () => {
    const rows = buildCustodyDays([schedule()], [], opts("2026-01-06", "2026-01-18"));
    const transitions = rows.filter((r) => r.is_transition);
    expect(transitions.map((t) => t.day)).toEqual(["2026-01-12"]);
    expect(transitions[0].from_parent_id).toBe(PA);
    expect(transitions[0].parent_id).toBe(PB);
  });

  it("builds display strings the hub surfaces verbatim", () => {
    const rows = buildCustodyDays(
      [schedule({ exchange_time: "18:00" })], [], opts("2026-01-11", "2026-01-12"));
    expect(rows[0]).toMatchObject({ title: "Sam with Dad", subtitle: "With Dad", is_transition: 0 });
    expect(rows[1]).toMatchObject({ title: "Sam → Mom", subtitle: "Handoff 6:00 PM", is_transition: 1 });
  });

  it("falls back to a timeless handoff label when no exchange time is set", () => {
    const rows = buildCustodyDays([schedule()], [], opts("2026-01-12", "2026-01-12"));
    expect(rows[0].subtitle).toBe("Handoff today");
  });

  it("applies overrides and records them as the row's source", () => {
    const ov = {
      id: "ov-1", child_id: "kid-1", start_date: "2026-01-06", end_date: "2026-01-07",
      parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB],
    };
    const rows = buildCustodyDays([schedule()], [ov], opts("2026-01-06", "2026-01-10"));
    expect(rows.map((r) => r.source)).toEqual(
      ["override", "override", "schedule", "schedule", "schedule"]);
    // The override both starts and ends a handoff.
    expect(rows.filter((r) => r.is_transition).map((r) => r.day))
      .toEqual(["2026-01-06", "2026-01-08"]);
  });

  it("ignores archived schedules and other children's overrides", () => {
    expect(buildCustodyDays([schedule({ status: "archived" })], [], opts("2026-01-05", "2026-01-11")))
      .toHaveLength(0);
    const foreign = {
      id: "ov-2", child_id: "other-kid", start_date: "2026-01-06", end_date: "2026-01-07",
      parent_id: PB, created_at: "2026-01-01T00:00:00Z", signers: [PA, PB],
    };
    const rows = buildCustodyDays([schedule()], [foreign], opts("2026-01-06", "2026-01-10"));
    expect(rows.every((r) => r.source === "schedule")).toBe(true);
  });

  it("skips days it cannot resolve instead of writing a null parent", () => {
    const broken = schedule({ pattern: "custom", cycle: "not json" });
    expect(buildCustodyDays([broken], [], opts("2026-01-05", "2026-01-11"))).toHaveLength(0);
  });

  it("keys rows so a rebuild is idempotent", () => {
    const a = buildCustodyDays([schedule()], [], opts("2026-01-05", "2026-01-11"));
    const b = buildCustodyDays([schedule()], [], opts("2026-01-05", "2026-01-11"));
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
  });

  it("writes the full row, exchange time included, for a handoff and an ordinary day", () => {
    const rows = buildCustodyDays([schedule({ exchange_time: "18:00" })], [], opts("2026-01-11", "2026-01-12"));
    expect(rows).toEqual([
      { id: "kid-1:2026-01-11", child_id: "kid-1", day: "2026-01-11", parent_id: PA, from_parent_id: null,
        is_transition: 0, exchange_time: "18:00", source: "schedule", title: "Sam with Dad", subtitle: "With Dad" },
      { id: "kid-1:2026-01-12", child_id: "kid-1", day: "2026-01-12", parent_id: PB, from_parent_id: PA,
        is_transition: 1, exchange_time: "18:00", source: "schedule", title: "Sam → Mom", subtitle: "Handoff 6:00 PM" },
    ]);
  });

  it("stores a null exchange time when the schedule has none", () => {
    const [row] = buildCustodyDays([schedule()], [], opts("2026-01-12", "2026-01-12"));
    expect(row.exchange_time).toBeNull();
  });

  it("names children and parents by id when no resolvers are given", () => {
    const rows = buildCustodyDays([schedule()], [], { startDate: "2026-01-11", endDate: "2026-01-12" });
    expect(rows.map((r) => r.title)).toEqual([`kid-1 with ${PA}`, `kid-1 → ${PB}`]);
    expect(rows.map((r) => r.subtitle)).toEqual([`With ${PA}`, "Handoff today"]);
  });

  it("does not call the first day of a schedule a handoff", () => {
    // The day before the version takes effect resolves to nobody, so there is
    // no parent to hand over from.
    const rows = buildCustodyDays([schedule({ effective_from: "2026-01-12" })], [], opts("2026-01-12", "2026-01-13"));
    expect(rows.map((r) => [r.day, r.parent_id, r.is_transition, r.from_parent_id]))
      .toEqual([["2026-01-12", PB, 0, null], ["2026-01-13", PB, 0, null]]);
  });

  it("returns nothing for no schedules", () => {
    expect(buildCustodyDays(null, [], opts("2026-01-05", "2026-01-06"))).toEqual([]);
    expect(buildCustodyDays(undefined, [], opts("2026-01-05", "2026-01-06"))).toEqual([]);
  });

  it("keeps children separate", () => {
    const two = [schedule(), schedule({ id: "sch-2", child_id: "kid-2", anchor_date: "2026-01-12" })];
    const rows = buildCustodyDays(two, [], opts("2026-01-05", "2026-01-06"));
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.child_id))).toEqual(new Set(["kid-1", "kid-2"]));
  });
});

describe("nextTransition", () => {
  // Built in beforeAll, not at collection: a fixture that throws while the
  // file is being collected fails no test, so Stryker scored such a mutant as
  // surviving instead of killed.
  let days;
  beforeAll(() => {
    days = buildCustodyDays(
      [schedule(), schedule({ id: "sch-2", child_id: "kid-2", anchor_date: "2026-01-08" })],
      [],
      { startDate: "2026-01-05", endDate: "2026-02-05", childName: () => "K", parentName: () => "P" },
    );
  });

  it("finds the soonest handoff at or after the given date", () => {
    expect(nextTransition(days, "2026-01-06", "kid-1").day).toBe("2026-01-12");
    expect(nextTransition(days, "2026-01-12", "kid-1").day).toBe("2026-01-12"); // inclusive
    expect(nextTransition(days, "2026-01-13", "kid-1").day).toBe("2026-01-19");
  });
  it("scopes to one child when asked, and spans all children when not", () => {
    expect(nextTransition(days, "2026-01-09", "kid-2").day).toBe("2026-01-15");
    expect(nextTransition(days, "2026-01-13").day).toBe("2026-01-15"); // kid-2 comes first
  });
  it("returns null past the end of the window", () => {
    expect(nextTransition(days, "2026-03-01", "kid-1")).toBe(null);
    expect(nextTransition([], "2026-01-05")).toBe(null);
  });
});

describe("handoff notes ↔ custody transitions", () => {
  // kid-1 flips every 7 days from the Monday anchor: 01-12, 01-19, 01-26 …
  // beforeAll, not collection time — see "nextTransition" above.
  let days;
  beforeAll(() => {
    days = buildCustodyDays([schedule({ exchange_time: "18:00" })], [],
      { startDate: "2026-01-06", endDate: "2026-02-15", childName: () => "Sam", parentName: (id) => (id === PA ? "Dad" : "Mom") });
  });
  const note = (over = {}) => ({
    id: "n1", child_id: "kid-1", note_date: "2026-01-19", category: "items",
    body: "Cleats in the blue bag", created_by: PA, created_at: "2026-01-15T00:00:00Z", ...over,
  });

  describe("upcomingTransitions", () => {
    it("offers future handoffs, nearest first — writing ahead is the normal path", () => {
      const out = upcomingTransitions(days, "2026-01-13");
      expect(out.map(t => t.day)).toEqual(["2026-01-19", "2026-01-26", "2026-02-02", "2026-02-09"]);
      expect(out[0].subtitle).toBe("Handoff 6:00 PM");
    });
    it("includes today's handoff — a note is still useful the morning of", () => {
      expect(upcomingTransitions(days, "2026-01-19")[0].day).toBe("2026-01-19");
    });
    it("never offers a past date", () => {
      expect(upcomingTransitions(days, "2026-01-20").every(t => t.day > "2026-01-19")).toBe(true);
    });
    it("scopes to one child and honours the limit", () => {
      const two = buildCustodyDays(
        [schedule(), schedule({ id: "s2", child_id: "kid-2", anchor_date: "2026-01-08" })], [],
        { startDate: "2026-01-06", endDate: "2026-02-15", childName: () => "K", parentName: () => "P" });
      expect(upcomingTransitions(two, "2026-01-06", { childId: "kid-2" })
        .every(t => t.child_id === "kid-2")).toBe(true);
      expect(upcomingTransitions(two, "2026-01-06", { limit: 3 })).toHaveLength(3);
    });
    it("returns nothing rather than throwing when there is no schedule", () => {
      expect(upcomingTransitions([], "2026-01-13")).toEqual([]);
      expect(upcomingTransitions(undefined, "2026-01-13")).toEqual([]);
    });
  });

  describe("groupNotesByTransition", () => {
    it("files a note written ahead under its future handoff", () => {
      const { groups, unanchored } = groupNotesByTransition([note()], days, "2026-01-13");
      expect(unanchored).toEqual([]);
      expect(groups).toHaveLength(1);
      expect(groups[0].transition.day).toBe("2026-01-19");
      expect(groups[0].isUpcoming).toBe(true);
      expect(groups[0].notes).toHaveLength(1);
    });

    it("collects several notes under one handoff", () => {
      const notes = [note({ id: "a" }), note({ id: "b", category: "health" })];
      const { groups } = groupNotesByTransition(notes, days, "2026-01-13");
      expect(groups).toHaveLength(1);
      expect(groups[0].notes.map(n => n.id)).toEqual(["a", "b"]);
    });

    it("marks a past handoff as no longer upcoming", () => {
      const { groups } = groupNotesByTransition([note()], days, "2026-01-25");
      expect(groups[0].isUpcoming).toBe(false);
    });

    it("orders soonest-upcoming first, then past most-recent first", () => {
      const notes = [
        note({ id: "past",   note_date: "2026-01-12" }),
        note({ id: "far",    note_date: "2026-02-02" }),
        note({ id: "soon",   note_date: "2026-01-19" }),
        note({ id: "older",  note_date: "2026-01-05" }),
      ];
      const { groups } = groupNotesByTransition(notes, days, "2026-01-13");
      // 2026-01-05 precedes the window, so it has no transition to attach to.
      expect(groups.map(g => g.notes[0].id)).toEqual(["soon", "far", "past"]);
    });

    it("keeps a note whose handoff moved, rather than losing it", () => {
      // The append-only log must never go invisible because derived state
      // changed underneath it — this is the whole reason for the date anchor.
      const moved = groupNotesByTransition([note({ note_date: "2026-01-20" })], days, "2026-01-13");
      expect(moved.groups).toEqual([]);
      expect(moved.unanchored.map(n => n.note_date)).toEqual(["2026-01-20"]);
    });

    it("keeps notes when the schedule is archived entirely", () => {
      const { groups, unanchored } = groupNotesByTransition([note()], [], "2026-01-13");
      expect(groups).toEqual([]);
      expect(unanchored).toHaveLength(1);
    });

    it("does not attach another child's note to this child's handoff", () => {
      const { groups, unanchored } = groupNotesByTransition(
        [note({ child_id: "kid-2" })], days, "2026-01-13");
      expect(groups).toEqual([]);
      expect(unanchored).toHaveLength(1);
    });

    it("sorts unanchored notes newest first and handles empty input", () => {
      const notes = [note({ id: "old", note_date: "2026-03-01" }), note({ id: "new", note_date: "2026-03-09" })];
      const { unanchored } = groupNotesByTransition(notes, days, "2026-01-13");
      expect(unanchored.map(n => n.id)).toEqual(["new", "old"]);
      expect(groupNotesByTransition([], days, "2026-01-13")).toEqual({ groups: [], unanchored: [] });
      expect(groupNotesByTransition(undefined, undefined, "2026-01-13")).toEqual({ groups: [], unanchored: [] });
    });
  });

  describe("notesForTransition", () => {
    it("counts only this child's notes on that day", () => {
      const notes = [note(), note({ id: "n2" }), note({ id: "n3", child_id: "kid-2" }), note({ id: "n4", note_date: "2026-01-26" })];
      expect(notesForTransition(notes, "kid-1", "2026-01-19").map(n => n.id)).toEqual(["n1", "n2"]);
      expect(notesForTransition(notes, "kid-1", "2026-02-02")).toEqual([]);
      expect(notesForTransition(undefined, "kid-1", "2026-01-19")).toEqual([]);
    });
  });
});

describe("pairingState", () => {
  it("is unpaired with no partner, and active once both have named each other", () => {
    expect(pairingState({ partnerId: null, reciprocal: false, proposalPending: false })).toBe("unpaired");
    expect(pairingState({ partnerId: PB, reciprocal: true, proposalPending: false })).toBe("active");
  });

  it("is awaiting while the hub reports the caller's own proposal live", () => {
    // Includes a RE-proposal to a former co-parent: it must not read as
    // "ended" when the invitation on the table is new.
    expect(pairingState({ partnerId: PB, reciprocal: false, proposalPending: true })).toBe("awaiting");
  });

  it("is ended — not awaiting — when the other side tore the pairing down", () => {
    // The difference the parent feels: "they'll confirm any moment" versus
    // "this is over". The hub clears the survivor's session on unpair, so this
    // is reported whatever the two of them did while paired.
    expect(pairingState({ partnerId: PB, reciprocal: false, proposalPending: false })).toBe("ended");
  });
});



describe("messagesCoParent", () => {
  const other = { id: "them", name: "Sam" };

  it("is the paired co-parent while they are an adult on the roster", () => {
    expect(messagesCoParent({ canManage: true, partnerId: "them", paired: other, pairedIsAdult: true, candidate: null })).toBe(other);
  });

  it("is nobody when the pairing names someone who has left the space", () => {
    // The pairing row outlives the roster. A stale pairing never falls back to
    // a guess: the candidate here must not be picked up instead.
    expect(messagesCoParent({ canManage: true, partnerId: "gone", paired: undefined, pairedIsAdult: false, candidate: other })).toBeNull();
  });

  it("is nobody when the paired member is no longer an adult", () => {
    expect(messagesCoParent({ canManage: true, partnerId: "them", paired: other, pairedIsAdult: false, candidate: null })).toBeNull();
  });

  it("is the one adult it could only be when nobody is paired", () => {
    expect(messagesCoParent({ canManage: true, partnerId: null, paired: null, pairedIsAdult: false, candidate: other })).toBe(other);
    expect(messagesCoParent({ canManage: true, partnerId: null, paired: null, pairedIsAdult: false, candidate: null })).toBeNull();
  });

  it("is nobody for a child, whatever the pairing says", () => {
    expect(messagesCoParent({ canManage: false, partnerId: "them", paired: other, pairedIsAdult: true, candidate: other })).toBeNull();
  });
});

describe("hubMessagesUrl", () => {
  it("opens the conversation with a member, or the inbox without one", () => {
    expect(hubMessagesUrl("https://hub.example", "m-1")).toBe("https://hub.example/messages?with=m-1");
    expect(hubMessagesUrl("https://hub.example")).toBe("https://hub.example/messages");
    expect(hubMessagesUrl("https://hub.example", null)).toBe("https://hub.example/messages");
  });

  it("encodes the member id", () => {
    expect(hubMessagesUrl("https://hub.example", "a b&c=d")).toBe("https://hub.example/messages?with=a%20b%26c%3Dd");
  });

  it("is empty with no hub origin, so the card offers no dead link", () => {
    expect(hubMessagesUrl("", "m-1")).toBe("");
  });
});

// ── Standing schedules as countersigned agreements (1.6.0) ──────────────────

describe("compileCycle", () => {
  it("compiles every named pattern to a day-by-day party array", () => {
    expect(compileCycle("alternating_weeks")).toEqual(
      [..."aaaaaaa", ..."bbbbbbb"].map(c => c),
    );
    expect(compileCycle("two_two_three")).toHaveLength(14);
    expect(compileCycle("alternating_weekends")).toHaveLength(14);
  });

  it("passes a custom cycle through normalization", () => {
    expect(compileCycle("custom", "a,b,x")).toEqual([]);
    expect(compileCycle("custom", ["a", "b", "b"])).toEqual(["a", "b", "b"]);
  });

  it("returns nothing for a pattern it cannot compile", () => {
    // The caller treats [] as "cannot propose" — an agreement whose day-by-day
    // rule the hub could not read would be a promise the server cannot keep.
    expect(compileCycle("something_new")).toEqual([]);
    expect(compileCycle("custom", "")).toEqual([]);
  });
});

describe("custodyKeyForDate with a compiled cycle", () => {
  it("prefers the frozen cycle over the pattern name", () => {
    // Same array the hub materializer projects, so the in-app grid and the
    // server's custody days cannot disagree about a day.
    const version = {
      pattern: "alternating_weeks",
      cycle: JSON.stringify(["b", "b", "a"]),
      anchor_date: "2026-03-02",
      parent_a_id: "mom", parent_b_id: "dad", child_id: "kid",
    };
    expect(custodyKeyForDate(version, "2026-03-02")).toBe("b");
    expect(custodyKeyForDate(version, "2026-03-04")).toBe("a");
    // And still resolves correctly before the anchor.
    expect(custodyKeyForDate(version, "2026-03-01")).toBe("a");
  });
});

describe("mergeScheduleVersion", () => {
  const amendment = {
    id: "v2", child_id: "kid", pattern: "custom", cycle: '["a","b"]',
    anchor_date: "2026-03-02", proposed_by: "mom", created_at: "2026-02-01T00:00:00Z",
  };

  it("is a draft until the hub has an agreement row for it", () => {
    const merged = mergeScheduleVersion(amendment, undefined);
    expect(merged.status).toBe("draft");
    expect(merged.household_a_agreed).toBe(0);
  });

  it("takes every term from the frozen snapshot once one is bound", () => {
    // What the second parent reads must be exactly what they would sign, so a
    // post-proposal edit to the amendment row can never reach the display.
    const merged = mergeScheduleVersion(
      { ...amendment, anchor_date: "2099-01-01", pattern: "alternating_weeks" },
      {
        id: "v2", status: "pending", household_a_agreed: 1, household_b_agreed: 0,
        child_id: "kid", pattern: "custom", cycle: '["a","b"]', anchor_date: "2026-03-02",
        timezone: "America/Denver", base_version_id: "v1", proposed_by: "mom",
      },
    );
    expect(merged.anchor_date).toBe("2026-03-02");
    expect(merged.pattern).toBe("custom");
    expect(merged.base_version_id).toBe("v1");
    expect(merged.household_a_agreed).toBe(1);
  });

  it("survives the loss of its amendment row", () => {
    const merged = mergeScheduleVersion({ id: "v1" }, {
      id: "v1", status: "agreed", child_id: "kid", cycle: '["a"]',
      anchor_date: "2026-01-01", agreed_at: "2026-01-02T00:00:00Z",
      household_a_agreed: 1, household_b_agreed: 1,
    });
    expect(merged.status).toBe("agreed");
    expect(merged.agreed_at).toBe("2026-01-02T00:00:00Z");
  });
});

describe("version selection", () => {
  const versions = [
    { id: "v0", child_id: "kid", status: "superseded" },
    { id: "v1", child_id: "kid", status: "agreed" },
    { id: "v2", child_id: "kid", status: "pending", created_at: "2026-02-01T00:00:00Z" },
    { id: "v3", child_id: "other", status: "agreed" },
    { id: "v4", child_id: "kid", status: "declined" },
  ];

  it("finds the version in force, per child", () => {
    expect(agreedVersion(versions, "kid").id).toBe("v1");
    expect(agreedVersion(versions, "nobody")).toBeNull();
  });

  it("finds the open proposal and ignores resolved ones", () => {
    expect(openAmendment(versions, "kid").id).toBe("v2");
    expect(openAmendment(versions, "other")).toBeNull();
  });

  it("prefers the newest of two open proposals", () => {
    const two = [
      { id: "old", child_id: "kid", status: "pending", created_at: "2026-01-01T00:00:00Z" },
      { id: "new", child_id: "kid", status: "pending", created_at: "2026-03-01T00:00:00Z" },
    ];
    expect(openAmendment(two, "kid").id).toBe("new");
  });
});

describe("amendmentStance", () => {
  const proposal = (over = {}) => ({
    id: "v2", status: "pending", proposed_by: "mom",
    household_a_agreed: 1, household_b_agreed: 0, ...over,
  });

  it("tells the proposer they are waiting on the other parent", () => {
    expect(amendmentStance(proposal(), "mom")).toBe("awaiting_them");
    expect(canSignAmendment(proposal(), "mom")).toBe(false);
  });

  it("tells the other parent it is their signature that is missing", () => {
    expect(amendmentStance(proposal(), "dad")).toBe("awaiting_you");
    expect(canSignAmendment(proposal(), "dad")).toBe(true);
  });

  it("lets a proposer whose own bootstrap signature failed retry it", () => {
    // The propose and the signature are two calls; the second can fail on its
    // own, and the proposal would otherwise be unsignable by anyone.
    const stalled = proposal({ household_a_agreed: 0 });
    expect(amendmentStance(stalled, "mom")).toBe("awaiting_you");
    expect(canSignAmendment(stalled, "mom")).toBe(true);
  });

  it("refuses to sign anything already resolved", () => {
    expect(canSignAmendment(proposal({ status: "agreed" }), "dad")).toBe(false);
    expect(canSignAmendment(proposal({ status: "declined" }), "dad")).toBe(false);
    expect(canSignAmendment(null, "dad")).toBe(false);
  });

  it("takes the hub's word over its own guess about which side signed", () => {
    // A co-parent seat replaced while a proposal is open: the new steward did
    // not propose it, so the guess puts them on the wrong side and offers a
    // countersign button that changes nothing however often it is pressed.
    // `already_agreed` from /api/agree is the correction.
    expect(amendmentStance(proposal(), "newsteward")).toBe("awaiting_you");
    expect(amendmentStance(proposal(), "newsteward", true)).toBe("awaiting_them");
    expect(canSignAmendment(proposal(), "newsteward", true)).toBe(false);
  });

  it("never lets the correction hand out authority the guess withheld", () => {
    // The override only ever moves toward "signed". Nothing about the hub
    // reporting a prior signature should turn a read-only view into a signable
    // one, so `false` leaves the ordinary derivation exactly as it was.
    expect(canSignAmendment(proposal(), "dad", false)).toBe(true);
    expect(canSignAmendment(proposal({ status: "agreed" }), "dad", true)).toBe(false);
  });
});


describe("scheduleNoticeAudience", () => {
  const coParentA = { id: "a", role: "adult", isAdmin: true, hasLogin: true };
  const coParentB = { id: "b", role: "adult", isAdmin: true, hasLogin: true };
  const stepParent = { id: "step", role: "adult", isAdmin: false, hasLogin: true };
  const child = { id: "kid", role: "child", isAdmin: false, hasLogin: false };

  it("addresses the other co-parent, not the pairing", () => {
    // The bug this replaces: notifications went to the app's partner_config
    // row, so two co-parents who never completed the in-app pairing step could
    // have a schedule proposed, countersigned and superseded in silence.
    expect(scheduleNoticeAudience([coParentA, coParentB, child], "a")).toEqual(["b"]);
  });

  it("does not notify a child", () => {
    expect(scheduleNoticeAudience([coParentA, child], "a")).toEqual([]);
  });

  it("prefers the co-parents over a supporting adult", () => {
    // A step-parent may READ the schedule; they are not a party to changing it,
    // so they are not who a countersignature request is addressed to.
    expect(scheduleNoticeAudience([coParentA, coParentB, stepParent], "a")).toEqual(["b"]);
  });

  it("falls back to every other adult rather than going silent", () => {
    // Fails OPEN, deliberately and unlike an access decision: the recipient can
    // already read the schedule, so the only cost of over-delivery is a
    // notification, while under-delivery is the silence being fixed.
    expect(scheduleNoticeAudience([coParentA, stepParent], "a")).toEqual(["step"]);
  });

  it("returns nobody when the proposer is alone", () => {
    expect(scheduleNoticeAudience([coParentA], "a")).toEqual([]);
    expect(scheduleNoticeAudience([], "a")).toEqual([]);
    expect(scheduleNoticeAudience(null, "a")).toEqual([]);
  });
});

// ── The effective window ─────────────────────────────────────────────────────

describe("a version's effective window", () => {
  const ended = schedule({ effective_to: "2026-03-01" });
  const future = schedule({ effective_from: "2026-06-01" });

  it("resolves nobody outside the window, as the hub's projector does", () => {
    // The bug: the grid ignored the window, so a schedule both parents had
    // ended went on painting a full rotation a year later.
    expect(effectiveForDate(ended, [], "2026-03-01").parent_id).toBe(PB);
    expect(effectiveForDate(ended, [], "2026-03-02").parent_id).toBeNull();
    expect(effectiveForDate(ended, [], "2027-03-01").parent_id).toBeNull();
    expect(effectiveForDate(future, [], "2026-05-31").parent_id).toBeNull();
    expect(effectiveForDate(future, [], "2026-06-01").parent_id).not.toBeNull();
  });

  it("does not let a swap resurrect a day outside the window", () => {
    // The projector clamps to the window before it looks at exceptions.
    const ov = [{ id: "o", child_id: "kid-1", start_date: "2026-03-05", end_date: "2026-03-06", parent_id: PA, created_at: "x", signers: [PA, PB] }];
    expect(effectiveForDate(ended, ov, "2026-03-05")).toEqual({ parent_id: null, source: "schedule" });
  });

  it("is inclusive at both ends and open where a bound is absent", () => {
    expect(withinEffectiveWindow(schedule(), "1999-01-01")).toBe(true);
    expect(withinEffectiveWindow(ended, "2026-03-01")).toBe(true);
    expect(withinEffectiveWindow(future, "2026-06-01")).toBe(true);
    expect(withinEffectiveWindow(null, "2026-06-01")).toBe(false);
  });

  it("knows an ended schedule from one that merely has an end date", () => {
    expect(scheduleHasEnded(ended, "2026-03-01")).toBe(false);   // its last day
    expect(scheduleHasEnded(ended, "2026-03-02")).toBe(true);
    expect(scheduleHasEnded(schedule(), "2030-01-01")).toBe(false);
    expect(scheduleHasEnded(null, "2030-01-01")).toBe(false);
  });

  it("stops the preview at the end date too", () => {
    const rows = buildCustodyDays([ended], [], { startDate: "2026-02-27", endDate: "2026-03-05" });
    expect(rows.map((r) => r.day)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});

describe("calendarCell", () => {
  const today = "2026-03-10";
  const sch = schedule();
  const record = new Map([
    ["2026-03-02", { day: "2026-03-02", parent_id: "grandma", source: "cycle" }],
    ["2026-03-03", { day: "2026-03-03", parent_id: PA, source: "exception" }],
  ]);

  it("draws a past day from the record, whoever the version in force names now", () => {
    // Recomputing would say PB (2026-03-02 is in B's week); the record says who
    // actually had the child, under whatever version applied then.
    expect([PA, PB]).toContain(effectiveForDate(sch, [], "2026-03-02").parent_id);
    expect(calendarCell(sch, [], record, "2026-03-02", today)).toEqual({ parent_id: "grandma", source: "record" });
  });

  it("marks a past day a countersigned swap moved", () => {
    expect(calendarCell(sch, [], record, "2026-03-03", today).source).toBe("override");
  });

  it("leaves a past day with no row empty instead of inventing one", () => {
    expect(calendarCell(sch, [], record, "2026-03-04", today)).toEqual({ parent_id: null, source: "record" });
    expect(calendarCell(sch, [], null, "2026-03-04", today).parent_id).toBeNull();
  });

  it("computes today and the future from the agreed version, past any horizon", () => {
    expect(calendarCell(sch, [], record, today, today)).toEqual(effectiveForDate(sch, [], today));
    expect(calendarCell(sch, [], record, "2029-06-01", today)).toEqual(effectiveForDate(sch, [], "2029-06-01"));
  });

  it("draws nothing after an ended schedule's last day", () => {
    const ended = schedule({ effective_to: "2026-03-12" });
    expect(calendarCell(ended, [], record, "2026-03-12", today).parent_id).not.toBeNull();
    expect(calendarCell(ended, [], record, "2026-03-13", today).parent_id).toBeNull();
  });
});

describe("monthBounds", () => {
  it("gives the first and last day, across leap years and year ends", () => {
    expect(monthBounds(2026, 1)).toEqual({ first: "2026-02-01", last: "2026-02-28" });
    expect(monthBounds(2028, 1)).toEqual({ first: "2028-02-01", last: "2028-02-29" });
    expect(monthBounds(2026, 11)).toEqual({ first: "2026-12-01", last: "2026-12-31" });
  });
});

// ── Swaps: horizon, parties, the stalled state ───────────────────────────────

describe("validateSwap against the horizon and the schedule", () => {
  const today = "2026-07-04";
  const sch = schedule();
  const base = {
    requester_id: PA, responder_id: PB, child_id: "kid-1",
    start_date: "2026-07-10", end_date: "2026-07-12", to_parent_id: PA,
  };

  it("accepts a swap that starts on the last projected day and refuses the day after", () => {
    const edge = addDays(today, SWAP_HORIZON_DAYS);
    expect(validateSwap({ ...base, start_date: edge, end_date: edge }, today).ok).toBe(true);
    const beyond = addDays(edge, 1);
    const refused = validateSwap({ ...base, start_date: beyond, end_date: beyond }, today);
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain(String(SWAP_HORIZON_DAYS));
    expect(refused.error).toContain(edge);
  });

  it("allows a swap that starts inside the horizon and runs past it", () => {
    expect(validateSwap({ ...base, start_date: addDays(today, 119), end_date: addDays(today, 130) }, today).ok).toBe(true);
  });

  it("refuses a responder who is not the child's other parent", () => {
    // The app's own refusal — the hub would lock this swap (see swapPartyIssue).
    const v = validateSwap({ ...base, responder_id: "step-parent" }, today, { schedule: sch });
    expect(v.ok).toBe(false);
    expect(v.error).toMatch(/two parents/);
  });

  it("refuses a requester who is not a parent on the schedule, and a third-party recipient", () => {
    expect(validateSwap({ ...base, requester_id: "step-parent" }, today, { schedule: sch }).ok).toBe(false);
    expect(validateSwap({ ...base, to_parent_id: "grandma" }, today, { schedule: sch }).ok).toBe(false);
  });

  it("refuses a swap with no agreed schedule, an ended one, or dates outside it", () => {
    expect(validateSwap(base, today, { schedule: null }).ok).toBe(false);
    expect(validateSwap(base, today, { schedule: schedule({ effective_to: "2026-07-01" }) }).ok).toBe(false);
    expect(validateSwap(base, today, { schedule: schedule({ effective_to: "2026-07-11" }) }).ok).toBe(false);
    expect(validateSwap(base, today, { schedule: sch })).toEqual({ ok: true });
  });

  it("says the schedule has ended rather than that the dates fall outside it", () => {
    expect(validateSwap(base, today, { schedule: schedule({ effective_to: "2026-07-01" }) }))
      .toEqual({ ok: false, error: "This child's schedule has ended, so there is nothing for a swap to change." });
    expect(validateSwap(base, today, { schedule: schedule({ effective_to: "2026-07-11" }) }))
      .toEqual({ ok: false, error: "Those dates fall outside the agreed schedule." });
  });

  it("checks nothing about the schedule when none is passed", () => {
    expect(validateSwap({ ...base, responder_id: "anyone" }, today)).toEqual({ ok: true });
  });
});

describe("swapPartyIssue", () => {
  const sch = schedule();
  const swap = { requester_id: PA, responder_id: PB, to_parent_id: PB };

  it("passes the two parents in either direction", () => {
    expect(swapPartyIssue(swap, sch)).toBeNull();
    expect(swapPartyIssue({ requester_id: PB, responder_id: PA, to_parent_id: PA }, sch)).toBeNull();
  });

  it("names a swap one parent made with somebody else", () => {
    expect(swapPartyIssue({ ...swap, responder_id: "step-parent" }, sch)).toMatch(/two parents/);
    expect(swapPartyIssue({ requester_id: "kid-a", responder_id: "kid-b", to_parent_id: PA }, sch)).toMatch(/two parents/);
    expect(swapPartyIssue({ requester_id: PA, responder_id: PA, to_parent_id: PA }, sch)).toMatch(/two parents/);
  });

  it("names a swap that hands the child to a third person", () => {
    expect(swapPartyIssue({ ...swap, to_parent_id: "grandma" }, sch)).toMatch(/one of the child's two parents/);
  });

  it("has nothing to check against without a schedule", () => {
    expect(swapPartyIssue(swap, null)).toMatch(/no agreed schedule/);
  });
});

describe("a swap both parents signed that never locked", () => {
  const today = "2026-07-04";
  const stalled = {
    status: "pending", requester_id: PA, responder_id: PB, requester_agreed: 1, responder_agreed: 1,
    start_date: "2026-07-10", end_date: "2026-07-12",
  };

  it("is recognised only with both signatures on a pending row", () => {
    expect(swapIsStalled(stalled)).toBe(true);
    expect(swapIsStalled({ ...stalled, responder_agreed: 0 })).toBe(false);
    expect(swapIsStalled({ ...stalled, status: "locked" })).toBe(false);
    expect(swapIsStalled(null)).toBe(false);
    // The state the ordinary buttons cannot reach, which is why it needs naming.
    expect(canMemberAgreeToSwap(stalled, PA)).toBe(false);
    expect(canMemberAgreeToSwap(stalled, PB)).toBe(false);
  });

  it("says why, from the dates", () => {
    expect(swapStallReason(stalled, today)).toBe("retry");
    expect(swapStallReason({ ...stalled, start_date: "2026-07-01", end_date: "2026-07-03" }, today)).toBe("past");
    expect(swapStallReason({ ...stalled, start_date: "2026-07-01", end_date: "2026-07-04" }, today)).toBe("retry");
    const far = addDays(today, SWAP_HORIZON_DAYS + 1);
    expect(swapStallReason({ ...stalled, start_date: far, end_date: far }, today)).toBe("too_far");
    expect(swapStallReason({ ...stalled, start_date: far, end_date: far }, addDays(today, 1))).toBe("retry");
  });

  it("has no reason for a swap that is not stalled", () => {
    expect(swapStallReason({ ...stalled, responder_agreed: 0 }, today)).toBeNull();
  });
});

// ── Versions: unsigned rows, signatures, who may start a schedule ────────────

describe("mergeScheduleVersion on a row nobody has signed", () => {
  const amendment = {
    id: "v9", child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", pattern: "two_two_three",
    cycle: '["a","b"]', anchor_date: "2026-03-02", proposed_by: "mom", household_b_id: "home-b",
  };
  // What the hub writes the moment the row is created: the id, the init columns
  // (both households, the child, the base version), flags at 0 — and no terms.
  const bootstrapped = {
    id: "v9", household_a_id: "home-a", household_b_id: "home-b", child_id: "kid", base_version_id: null,
    household_a_agreed: 0, household_b_agreed: 0, status: "pending",
    pattern: null, cycle: null, anchor_date: null, parent_a_id: null, parent_b_id: null, proposed_by: null,
  };

  it("keeps the amendment's terms rather than reading nulls as a snapshot", () => {
    const merged = mergeScheduleVersion(amendment, bootstrapped);
    expect(merged.status).toBe("pending");
    expect(merged.pattern).toBe("two_two_three");
    expect(merged.anchor_date).toBe("2026-03-02");
    expect(merged.parent_a_id).toBe("mom");
    expect(merged.proposed_by).toBe("mom");
  });

  it("still takes the snapshot the moment one is bound", () => {
    const merged = mergeScheduleVersion(amendment, {
      ...bootstrapped, household_a_agreed: 1, pattern: "custom", cycle: '["b","a"]', anchor_date: "2026-04-06",
      parent_a_id: "mom", parent_b_id: "dad", proposed_by: "mom",
    });
    expect(merged.pattern).toBe("custom");
    expect(merged.anchor_date).toBe("2026-04-06");
  });
});

describe("versionSignatures", () => {
  it("is 'both' only with both signatures on the row", () => {
    expect(versionSignatures({ status: "agreed", household_a_agreed: 1, household_b_agreed: 1 })).toBe("both");
  });

  it("is 'one' for a version the hub locked on the proposer's signature alone", () => {
    // No second party existed, so nothing was countersigned — and the app must
    // not say it was, however `agreed` the status reads.
    expect(versionSignatures({ status: "agreed", household_a_agreed: 1, household_b_agreed: 0 })).toBe("one");
    expect(versionSignatures(null)).toBe("one");
  });

  it("carries the second seat through the merge, with or without an amendment row", () => {
    expect(mergeScheduleVersion({ id: "v" }, { id: "v", status: "agreed", cycle: '["a"]', household_b_id: null }).household_b_id).toBeNull();
    expect(mergeScheduleVersion({ id: "v", household_b_id: "home-b" }, undefined).household_b_id).toBe("home-b");
  });
});

describe("childrenOpenForNewSchedule", () => {
  const kids = [{ id: "k1" }, { id: "k2" }, { id: "k3" }, { id: "k4" }, { id: "k5" }];
  const versions = [
    { child_id: "k1", status: "agreed" },
    { child_id: "k2", status: "pending" },
    { child_id: "k3", status: "draft" },       // proposed, signature never landed
    { child_id: "k5", status: "withdrawn" },
    { child_id: "k5", status: "superseded" },
  ];

  it("offers only children with no schedule, proposal or draft", () => {
    expect(childrenOpenForNewSchedule(kids, versions, [{ child_id: "k4" }]).map((k) => k.id)).toEqual(["k5"]);
  });

  it("offers everyone in a new space and tolerates missing lists", () => {
    expect(childrenOpenForNewSchedule(kids, null, null)).toHaveLength(5);
    expect(childrenOpenForNewSchedule(null, versions, [])).toEqual([]);
  });
});

// ── One definition of a proposal's terms ─────────────────────────────────────

describe("scheduleProposalTerms", () => {
  const fields = {
    child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", pattern: "two_two_three",
    cycle: JSON.stringify(compileCycle("two_two_three")), cycle_length: 14, anchor_date: "2026-03-02",
    exchange_time: "17:00", timezone: "America/Denver", rationale: "closer to school", base_version_id: "v1",
  };

  it("builds the same terms from the form as from a saved draft of the same fields", () => {
    // The form's read carries bookkeeping the draft row does not, and the draft
    // row carries columns the form does not; neither may reach the proposal.
    const form = { ...fields, cycleError: null, cycleTyped: false };
    const draft = { ...fields, id: "dr", author_id: "mom", created_at: "x", updated_at: "y" };
    expect(scheduleProposalTerms(form, "UTC")).toEqual(scheduleProposalTerms(draft, "UTC"));
    expect(draftProposalTerms).toBe(scheduleProposalTerms);
  });

  it("never carries an end date forward from the version being amended", () => {
    // The bug: amending an ENDED schedule inherited its past end date, so the
    // new rotation both parents countersigned published no days at all.
    const ended = { ...fields, id: "v1", effective_from: "2026-01-01", effective_to: "2026-02-01" };
    const terms = scheduleProposalTerms({ ...ended, base_version_id: ended.id }, "UTC");
    expect(terms.effective_to).toBeNull();
    expect(terms.effective_from).toBeNull();
    // And restarting it unchanged is a real change, not a no-op to refuse.
    expect(describeScheduleChange(ended, terms)).toBe("when it starts and when it ends");
  });
});

// ── Typing a cycle ───────────────────────────────────────────────────────────

describe("parseCycleInput", () => {
  it("reads commas, spaces and capitals alike", () => {
    expect(parseCycleInput("a,a,b,b")).toEqual({ cycle: ["a", "a", "b", "b"], error: null });
    expect(parseCycleInput(" A, a  b,B, ")).toEqual({ cycle: ["a", "a", "b", "b"], error: null });
  });

  it("names the wrong letter and where it is, instead of dropping the day", () => {
    // normalizeCycle would have returned 13 days here and said nothing.
    const typed = "a,a,v,b,a,a,a,b,b,a,a,b,b,b";
    expect(normalizeCycle(typed.split(","))).toHaveLength(13);
    const parsed = parseCycleInput(typed);
    expect(parsed.cycle).toEqual([]);
    expect(parsed.error).toContain('"v"');
    expect(parsed.error).toContain("Day 3");
  });

  it("refuses letters run together, which are not a cycle either", () => {
    expect(parseCycleInput("aabb").error).toContain('"aabb"');
  });

  it("asks for a cycle when there is none", () => {
    expect(parseCycleInput("").error).toMatch(/custom cycle/);
    expect(parseCycleInput(" , ,").error).toMatch(/custom cycle/);
    expect(parseCycleInput(null).cycle).toEqual([]);
  });
});

// ── Dates on the record ──────────────────────────────────────────────────────

describe("fmtHandoffDay", () => {
  const today = "2026-10-10";   // a Saturday
  const fmt = (day) => fmtHandoffDay(day, today, "en-US");

  it("shortens only the coming week to a weekday", () => {
    expect(fmt("2026-10-10")).toBe("Sat");
    expect(fmt("2026-10-16")).toBe("Fri");
    expect(fmt("2026-10-17")).toBe("Sat, Oct 17");
  });

  it("always dates a day in the past", () => {
    // The bug: `day - today < 7 days` is true of every past day, so a handoff
    // from months ago read as a bare "Fri".
    expect(fmt("2026-10-09")).toBe("Fri, Oct 9");
    expect(fmt("2026-07-10")).toBe("Fri, Jul 10");
  });

  it("adds the year when it is not this one", () => {
    expect(fmt("2025-10-10")).toBe("Fri, Oct 10, 2025");
    expect(fmt("2027-01-01")).toBe("Fri, Jan 1, 2027");
  });

  it("hands back what it cannot read", () => {
    expect(fmt("soon")).toBe("soon");
    expect(fmt(null)).toBe("");
  });
});

// ── The agreed timezone ──────────────────────────────────────────────────────

describe("unilateralStance", () => {
  const oneSignature = {
    status: "agreed", household_a_agreed: 1, household_b_agreed: 0,
    parent_a_id: "mom", parent_b_id: "dad", proposed_by: "mom",
  };

  it("names the other parent on a one-signature version as the one who never signed", () => {
    expect(unilateralStance(oneSignature, "dad")).toBe("unsigned_parent");
    expect(unilateralStance(oneSignature, "mom")).toBe("signer");
  });

  it("says nothing to an adult who is not one of the version's two parents", () => {
    expect(unilateralStance(oneSignature, "step")).toBeNull();
  });

  it("says nothing once both parents have signed, or with nothing to read", () => {
    expect(unilateralStance({ ...oneSignature, household_b_agreed: 1 }, "dad")).toBeNull();
    expect(unilateralStance(null, "dad")).toBeNull();
    expect(unilateralStance(oneSignature, undefined)).toBeNull();
  });
});

describe("scheduleSnapshot", () => {
  it("names every frozen term, with null for the ones the version leaves empty", () => {
    const snapshot = scheduleSnapshot({
      id: "v1", status: "agreed", household_a_agreed: 1, agreed_at: "2026-10-01T00:00:00Z",
      proposed_by: "mom", child_id: "kid", parent_a_id: "mom", parent_b_id: "dad",
      pattern: "alternating_weeks", cycle: '["a","b"]', cycle_length: 2, anchor_date: "2026-03-02",
      timezone: "America/Denver",
    });
    expect(snapshot).toEqual({
      proposed_by: "mom", child_id: "kid", parent_a_id: "mom", parent_b_id: "dad",
      pattern: "alternating_weeks", cycle: '["a","b"]', cycle_length: 2, anchor_date: "2026-03-02",
      exchange_time: null, timezone: "America/Denver", effective_from: null, effective_to: null,
      rationale: null, base_version_id: null,
    });
  });

  it("carries the date of a signature added after the version took effect through the merge", () => {
    const agreement = { id: "v", status: "agreed", cycle: '["a"]', countersigned_at: "2026-11-02T10:00:00Z" };
    expect(mergeScheduleVersion({ id: "v" }, agreement).countersigned_at).toBe("2026-11-02T10:00:00Z");
    expect(mergeScheduleVersion({ id: "v" }, { ...agreement, countersigned_at: undefined }).countersigned_at).toBeNull();
  });
});

describe("timeZoneDefaultSource", () => {
  it("is 'device' only when the space had nothing but UTC and the device supplied the default", () => {
    expect(timeZoneDefaultSource({ space: "UTC", device: "America/Denver" })).toBe("device");
    expect(timeZoneDefaultSource({ space: null, device: "America/Denver" })).toBe("device");
  });

  it("is null when the zone came from the space, from the row being edited, or from nowhere", () => {
    expect(timeZoneDefaultSource({ space: "America/New_York", device: "America/Denver" })).toBeNull();
    expect(timeZoneDefaultSource({ current: "UTC", space: "UTC", device: "America/Denver" })).toBeNull();
    expect(timeZoneDefaultSource({ space: "UTC", device: null })).toBeNull();
    expect(timeZoneDefaultSource({ space: "UTC", device: "UTC" })).toBeNull();
  });

  it("agrees with timeZoneChoices about which zone that default is", () => {
    const args = { space: "UTC", device: "America/Denver" };
    expect(timeZoneChoices(args).selected).toBe("America/Denver");
    expect(timeZoneDefaultSource(args)).toBe("device");
  });
});

describe("timeZoneChoices", () => {
  it("offers the device's zone when the space has only UTC to suggest, and starts on it", () => {
    // The bug: a tenant with no timezone reports UTC, the form offered the
    // tenant's zone and UTC, and so every schedule there was frozen to UTC.
    expect(timeZoneChoices({ space: "UTC", device: "America/Denver" }))
      .toEqual({ zones: ["UTC", "America/Denver"], selected: "America/Denver" });
  });

  it("starts on the space's zone when it has a real one, still offering the device's", () => {
    expect(timeZoneChoices({ space: "America/New_York", device: "America/Los_Angeles" }))
      .toEqual({ zones: ["America/New_York", "America/Los_Angeles", "UTC"], selected: "America/New_York" });
  });

  it("never moves a zone that is already a term of the version or draft", () => {
    expect(timeZoneChoices({ current: "UTC", space: "America/Denver", device: "Europe/Paris" }).selected).toBe("UTC");
    expect(timeZoneChoices({ current: "Asia/Tokyo", space: "UTC", device: null }).zones).toEqual(["Asia/Tokyo", "UTC"]);
  });

  it("falls back to UTC only when there is truly nothing else", () => {
    expect(timeZoneChoices({ space: "UTC", device: null })).toEqual({ zones: ["UTC"], selected: "UTC" });
    expect(timeZoneChoices()).toEqual({ zones: ["UTC"], selected: "UTC" });
  });
});

// ── Custody journal ─────────────────────────────────────────────────────────
describe("recentTransitions", () => {
  const days = [
    { child_id: "kid", day: "2026-09-20", is_transition: 1 },
    { child_id: "kid", day: "2026-10-01", is_transition: 1 },
    { child_id: "kid", day: "2026-10-05", is_transition: 0 },
    { child_id: "kid", day: "2026-10-11", is_transition: 1 },
    { child_id: "kid", day: "2026-10-12", is_transition: 1 },
  ];
  it("lists the last two weeks of transitions including today, most recent first, and nothing upcoming", () => {
    expect(recentTransitions(days, "2026-10-11").map((r) => r.day)).toEqual(["2026-10-11", "2026-10-01"]);
  });
  it("honours a custom window", () => {
    expect(recentTransitions(days, "2026-10-11", { days: 30 }).map((r) => r.day)).toEqual(["2026-10-11", "2026-10-01", "2026-09-20"]);
  });
});

describe("exchangeOutcome", () => {
  const e = (id, kind, by, at, extra = {}) => ({ id, child_id: "kid", day: "2026-10-01", kind, created_by: by, created_at: at, ...extra });
  it("is unrecorded with no entries", () => {
    expect(exchangeOutcome([], "kid", "2026-10-01").state).toBe("unrecorded");
  });
  it("takes one parent's account as the outcome", () => {
    const o = exchangeOutcome([e("1", "exchange_late", "a", "t1", { actual_time: "18:30" })], "kid", "2026-10-01");
    expect(o.state).toBe("exchange_late");
    expect(o.acknowledged).toBe(false);
  });
  it("is disputed when the parents' latest accounts differ", () => {
    const log = [e("1", "exchange_as_planned", "a", "t1"), e("2", "exchange_missed", "b", "t2")];
    expect(exchangeOutcome(log, "kid", "2026-10-01").state).toBe("disputed");
  });
  it("takes each parent at their latest word, never the other's", () => {
    const log = [e("1", "exchange_missed", "a", "t1"), e("2", "exchange_as_planned", "a", "t2"), e("3", "exchange_as_planned", "b", "t3")];
    expect(exchangeOutcome(log, "kid", "2026-10-01").state).toBe("exchange_as_planned");
  });
  it("is disputed when an entry is answered with a dispute, and acknowledged when acknowledged", () => {
    const base = e("1", "exchange_late", "a", "t1");
    expect(exchangeOutcome([base, e("2", "dispute", "b", "t2", { responds_to_id: "1" })], "kid", "2026-10-01").state).toBe("disputed");
    const ack = exchangeOutcome([base, e("3", "acknowledge", "b", "t2", { responds_to_id: "1" })], "kid", "2026-10-01");
    expect(ack.state).toBe("exchange_late");
    expect(ack.acknowledged).toBe(true);
  });
  it("does not carry an acknowledgement over to the account that replaced the one it answered", () => {
    const log = [e("1", "exchange_as_planned", "a", "t1"), e("2", "acknowledge", "b", "t2", { responds_to_id: "1" }),
      e("3", "exchange_missed", "a", "t3")];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.state).toBe("exchange_missed");
    expect(o.acknowledged).toBe(false);
    // Answering the account that stands is what acknowledges it.
    expect(exchangeOutcome([...log, e("4", "acknowledge", "b", "t4", { responds_to_id: "3" })], "kid", "2026-10-01").acknowledged).toBe(true);
  });
  it("lets a dispute lapse once the author changes their account, and stand when they only repeat it", () => {
    const missed = e("1", "exchange_missed", "a", "t1");
    const dispute = e("2", "dispute", "b", "t2", { responds_to_id: "1" });
    // A changes their account: B's objection was to something A no longer says.
    const changed = e("3", "exchange_as_planned", "a", "t3");
    expect(exchangeOutcome([missed, dispute, changed], "kid", "2026-10-01").state).toBe("exchange_as_planned");
    const acked = exchangeOutcome([missed, dispute, changed, e("4", "acknowledge", "b", "t4", { responds_to_id: "3" })], "kid", "2026-10-01");
    expect(acked).toMatchObject({ state: "exchange_as_planned", acknowledged: true });
    // A only repeats it: the objection stands.
    const repeated = e("5", "exchange_missed", "a", "t3");
    expect(exchangeOutcome([missed, dispute, repeated], "kid", "2026-10-01").state).toBe("disputed");
    // The record keeps the lapsed dispute either way.
    expect(exchangeOutcome([missed, dispute, changed], "kid", "2026-10-01").responses).toHaveLength(1);
  });

  it("reports which accounts stand and which answers still count, so corrections can be offered against them", () => {
    const first = e("1", "exchange_missed", "a", "t1");
    const corrected = e("2", "exchange_late", "a", "t2", { actual_time: "18:30" });
    const theirs = e("3", "exchange_late", "b", "t3");
    const dispute = e("4", "dispute", "b", "t4", { responds_to_id: "2" });
    const ack = e("5", "acknowledge", "b", "t5", { responds_to_id: "2" });
    const o = exchangeOutcome([first, corrected, theirs, dispute, ack], "kid", "2026-10-01");
    // A's correction replaced their first entry; both entries stay on the record.
    expect(o.standing.map((x) => x.id).sort()).toEqual(["2", "3"]);
    expect(o.entries.map((x) => x.id)).toEqual(["1", "2", "3"]);
    // B changed their answer: the acknowledgement is the one that counts.
    expect(o.current.map((x) => x.id)).toEqual(["5"]);
    expect(o).toMatchObject({ state: "exchange_late", acknowledged: true });
    expect(exchangeOutcome([], "kid", "2026-10-01")).toMatchObject({ standing: [], current: [] });
  });

  it("takes each answerer at their latest word on an account", () => {
    const late = e("1", "exchange_late", "a", "t1");
    const log = [late, e("2", "dispute", "b", "t2", { responds_to_id: "1" }), e("3", "acknowledge", "b", "t3", { responds_to_id: "1" })];
    expect(exchangeOutcome(log, "kid", "2026-10-01")).toMatchObject({ state: "exchange_late", acknowledged: true });
    const reversed = [late, e("2", "acknowledge", "b", "t2", { responds_to_id: "1" }), e("3", "dispute", "b", "t3", { responds_to_id: "1" })];
    expect(exchangeOutcome(reversed, "kid", "2026-10-01").state).toBe("disputed");
  });

  it("ignores answers to entries for another day and other children's entries", () => {
    const log = [e("1", "exchange_late", "a", "t1"), { ...e("9", "dispute", "b", "t2", { responds_to_id: "x" }), day: "2026-10-02" },
      { ...e("8", "exchange_missed", "b", "t3"), child_id: "other" }];
    expect(exchangeOutcome(log, "kid", "2026-10-01").state).toBe("exchange_late");
  });
});

describe("actualParentForDay", () => {
  const f = (id, parent, by, at) => ({ id, child_id: "kid", day: "2026-10-03", kind: "child_with", parent_id: parent, created_by: by, created_at: at });
  it("is null when nobody recorded the day", () => {
    expect(actualParentForDay([], "kid", "2026-10-03")).toBeNull();
  });
  it("names the recorded parent when the accounts agree", () => {
    const a = actualParentForDay([f("1", "pa", "a", "t1"), f("2", "pa", "b", "t2")], "kid", "2026-10-03");
    expect(a).toMatchObject({ parent_id: "pa", disputed: false });
  });
  it("is disputed, naming nobody, when the latest accounts differ", () => {
    const a = actualParentForDay([f("1", "pa", "a", "t1"), f("2", "pb", "b", "t2")], "kid", "2026-10-03");
    expect(a).toMatchObject({ parent_id: null, disputed: true });
  });
  it("ignores exchange entries on the same day", () => {
    const log = [{ id: "x", child_id: "kid", day: "2026-10-03", kind: "exchange_late", created_by: "a", created_at: "t" }];
    expect(actualParentForDay(log, "kid", "2026-10-03")).toBeNull();
  });
  it("ignores an entry that names nobody, rather than counting the day for no one", () => {
    expect(actualParentForDay([f("1", null, "a", "t1")], "kid", "2026-10-03")).toBeNull();
    expect(actualParentForDay([f("1", null, "a", "t1"), f("2", "pb", "b", "t2")], "kid", "2026-10-03"))
      .toMatchObject({ parent_id: "pb", disputed: false });
  });
});

describe("parentingTimeSummary", () => {
  const days = ["01", "02", "03", "04"].map((d, i) => ({ child_id: "kid", day: `2026-10-${d}`, parent_id: i < 2 ? "pa" : "pb" }));
  const f = (id, day, parent, by) => ({ id, child_id: "kid", day, kind: "child_with", parent_id: parent, created_by: by, created_at: id });
  it("counts planned days as recorded when nobody said otherwise", () => {
    const s = parentingTimeSummary(days, [], "kid", "2026-10");
    expect([...s.byParent.entries()]).toEqual([["pa", { planned: 2, recorded: 2 }], ["pb", { planned: 2, recorded: 2 }]]);
    expect(s).toMatchObject({ recorded: 0, disputed: 0 });
  });
  it("moves a recorded day to whoever was recorded", () => {
    const s = parentingTimeSummary(days, [f("1", "2026-10-03", "pa", "b")], "kid", "2026-10");
    expect(s.byParent.get("pa")).toEqual({ planned: 2, recorded: 3 });
    expect(s.byParent.get("pb")).toEqual({ planned: 2, recorded: 1 });
    expect(s.recorded).toBe(1);
  });
  it("counts a disputed day for nobody and tallies it", () => {
    const s = parentingTimeSummary(days, [f("1", "2026-10-03", "pa", "a"), f("2", "2026-10-03", "pb", "b")], "kid", "2026-10");
    expect(s.byParent.get("pa")).toEqual({ planned: 2, recorded: 2 });
    expect(s.byParent.get("pb")).toEqual({ planned: 2, recorded: 1 });
    expect(s.disputed).toBe(1);
  });
  it("stays within the month and the child", () => {
    const more = [...days, { child_id: "kid", day: "2026-11-01", parent_id: "pa" }, { child_id: "other", day: "2026-10-01", parent_id: "pb" }];
    const s = parentingTimeSummary(more, [], "kid", "2026-10");
    expect(s.byParent.get("pa")).toEqual({ planned: 2, recorded: 2 });
  });
});

// ── Holiday schedules ───────────────────────────────────────────────────────
// The dates below are the SAME fixtures the hub's cycle-projection tests pin
// (ruleSpan / resolveRecurring). The hub's projection is what counts; this
// arithmetic only previews it, so the two must name the same days.
describe("holidaySpan", () => {
  const preset = (id) => HOLIDAY_PRESETS.find((p) => p.id === id);
  it("matches the hub's fixtures for every rule kind", () => {
    expect(holidaySpan(preset("independence-day"), 2026)).toEqual({ start: "2026-07-04", end: "2026-07-04" });
    expect(holidaySpan(preset("thanksgiving"), 2026)).toEqual({ start: "2026-11-26", end: "2026-11-29" });
    expect(holidaySpan(preset("thanksgiving"), 2027)).toEqual({ start: "2027-11-25", end: "2027-11-28" });
    expect(holidaySpan(preset("mothers-day"), 2026)).toEqual({ start: "2026-05-10", end: "2026-05-10" });
    expect(holidaySpan(preset("memorial-day"), 2026)).toEqual({ start: "2026-05-25", end: "2026-05-25" });
    expect(holidaySpan(preset("easter"), 2026)).toEqual({ start: "2026-04-03", end: "2026-04-05" });
    expect(holidaySpan(preset("winter-break"), 2026)).toEqual({ start: "2026-12-20", end: "2027-01-03" });
  });
  it("computes Easter", () => {
    expect(easterSunday(2026)).toEqual({ month: 4, day: 5 });
    expect(easterSunday(2027)).toEqual({ month: 3, day: 28 });
    expect(easterSunday(2038)).toEqual({ month: 4, day: 25 });
  });
  it("lands February 29 on the 28th in a common year, and has no fifth Monday where there is none", () => {
    const leap = { kind: "fixed", month: 2, day: 29 };
    expect(holidaySpan(leap, 2028).start).toBe("2028-02-29");
    expect(holidaySpan(leap, 2027).start).toBe("2027-02-28");
    expect(holidaySpan({ kind: "nth_weekday", month: 2, week: 5, weekday: 1 }, 2026)).toBeNull();
    expect(holidaySpan({ kind: "nth_weekday", month: 3, week: 5, weekday: 1 }, 2026).start).toBe("2026-03-30");
  });
});

describe("easterSunday", () => {
  // Western (Gregorian) Easter, from published tables. 2008 and 2285 are among
  // the earliest possible dates, 1943 and 2038 the latest; 1954, 1981, 2049
  // and 2076 are the years Gauss's formula needs its two exceptions for.
  const KNOWN = {
    2000: [4, 23], 2001: [4, 15], 2002: [3, 31], 2003: [4, 20], 2004: [4, 11], 2005: [3, 27],
    2006: [4, 16], 2007: [4, 8], 2008: [3, 23], 2009: [4, 12], 2010: [4, 4], 2011: [4, 24],
    2012: [4, 8], 2013: [3, 31], 2014: [4, 20], 2015: [4, 5], 2016: [3, 27], 2017: [4, 16],
    2018: [4, 1], 2019: [4, 21], 2020: [4, 12], 2021: [4, 4], 2022: [4, 17], 2023: [4, 9],
    2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2028: [4, 16], 2029: [4, 1],
    2030: [4, 21], 2031: [4, 13], 2032: [3, 28], 2033: [4, 17], 2034: [4, 9], 2035: [3, 25],
    2036: [4, 13], 2037: [4, 5], 2038: [4, 25], 2039: [4, 10], 2040: [4, 1],
    1818: [3, 22], 1900: [4, 15], 1943: [4, 25], 1954: [4, 18], 1981: [4, 19],
    2049: [4, 18], 2076: [4, 19], 2100: [3, 28], 2285: [3, 22],
  };
  it.each(Object.entries(KNOWN))("Easter %s", (year, [month, day]) => {
    expect(easterSunday(Number(year))).toEqual({ month, day });
  });

  // An independent algorithm (Knuth, TAOCP 1.3.2 ex. 14, epact-based) as the
  // oracle across the whole Gregorian range the hub could be asked about.
  const knuth = (Y) => {
    const G = (Y % 19) + 1, C = Math.floor(Y / 100) + 1;
    const X = Math.floor((3 * C) / 4) - 12, Z = Math.floor((8 * C + 5) / 25) - 5;
    const D = Math.floor((5 * Y) / 4) - X - 10;
    let E = (((11 * G + 20 + Z - X) % 30) + 30) % 30;
    if ((E === 25 && G > 11) || E === 24) E += 1;
    let N = 44 - E;
    if (N < 21) N += 30;
    N = N + 7 - ((D + N) % 7);
    return N > 31 ? { month: 4, day: N - 31 } : { month: 3, day: N };
  };
  it("agrees with an independent algorithm for every year 1583-3000", () => {
    const wrong = [];
    for (let y = 1583; y <= 3000; y++) {
      const got = easterSunday(y), want = knuth(y);
      if (got.month !== want.month || got.day !== want.day) wrong.push(y);
    }
    expect(wrong).toEqual([]);
  });
});

describe("holidaySpan edges", () => {
  it("keeps a fifth weekday that falls on the month's last day", () => {
    // March 31, 2026 is the fifth Tuesday.
    expect(holidaySpan({ kind: "nth_weekday", month: 3, week: 5, weekday: 2 }, 2026)).toEqual({ start: "2026-03-31", end: "2026-03-31" });
  });
  it("keeps a range inside one year in that year, including a one-day range", () => {
    const range = (start, end) => ({ kind: "range", start, end });
    expect(holidaySpan(range({ month: 7, day: 1 }, { month: 7, day: 10 }), 2026)).toEqual({ start: "2026-07-01", end: "2026-07-10" });
    expect(holidaySpan(range({ month: 7, day: 4 }, { month: 7, day: 4 }), 2026)).toEqual({ start: "2026-07-04", end: "2026-07-04" });
  });
  it("has no span for a kind it does not know", () => {
    expect(holidaySpan({ kind: "lunar", month: 1, day: 1 }, 2026)).toBeNull();
  });
});

describe("nextHolidayOccurrence reach", () => {
  it("looks three years ahead, stepping over years the rule has no day", () => {
    // February has a fifth Monday only in a leap year that starts February on
    // a Monday: 2044 is the next after 2016, three years on from 2041.
    const rule = { id: "m5", label: "Fifth Monday", kind: "nth_weekday", month: 2, week: 5, weekday: 1, even_years: "a", odd_years: "a" };
    expect(nextHolidayOccurrence([rule], { a: "mom", b: "dad" }, 0, "2041-03-01")).toEqual({ start: "2044-02-29", parent_id: "mom" });
    expect(nextHolidayOccurrence([rule], { a: "mom", b: "dad" }, 0, "2040-03-01")).toBeNull();
  });
});

describe("holidayRuleReadable", () => {
  const fixed = { id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: null };
  it("reads a well-formed rule of each kind", () => {
    expect(holidayRuleReadable(fixed)).toBe(true);
    expect(holidayRuleReadable({ ...fixed, kind: "nth_weekday", day: undefined, month: 11, week: 4, weekday: 4 })).toBe(true);
    expect(holidayRuleReadable({ ...fixed, kind: "nth_weekday", day: undefined, month: 5, week: -1, weekday: 1 })).toBe(true);
    expect(holidayRuleReadable({ id: "e", label: "Easter", kind: "easter", offset_days: 0, even_years: "a", odd_years: "b" })).toBe(true);
    expect(holidayRuleReadable({ id: "w", label: "Winter", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: null, odd_years: "b" })).toBe(true);
  });
  it("refuses anything that is not an object", () => {
    for (const bad of [null, undefined, "rule", 7]) expect(holidayRuleReadable(bad)).toBe(false);
  });
  it("bounds the id and the label", () => {
    expect(holidayRuleReadable({ ...fixed, id: "x".repeat(64) })).toBe(true);
    expect(holidayRuleReadable({ ...fixed, id: "x".repeat(65) })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, id: "" })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, id: 5 })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, label: "x".repeat(80) })).toBe(true);
    expect(holidayRuleReadable({ ...fixed, label: "x".repeat(81) })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, label: "" })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, label: 5 })).toBe(false);
  });
  it("requires both party tags to be present and a or b or null", () => {
    expect(holidayRuleReadable({ ...fixed, even_years: "c" })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, odd_years: undefined })).toBe(false);
  });
  it("reads an exchange time only as a 24-hour HH:MM", () => {
    expect(holidayRuleReadable({ ...fixed, exchange_time: "09:30" })).toBe(true);
    expect(holidayRuleReadable({ ...fixed, exchange_time: "23:59" })).toBe(true);
    for (const bad of ["24:00", "9:30", "x09:30", "09:30x", "09:60", 930, null]) {
      expect(holidayRuleReadable({ ...fixed, exchange_time: bad })).toBe(false);
    }
  });
  it("bounds every numeric field, whichever kind carries it", () => {
    for (const over of [{ month: 0 }, { month: 13 }, { month: 7.5 }, { day: 0 }, { day: 32 }, { week: -2 }, { week: 6 },
      { weekday: -1 }, { weekday: 7 }, { offset_days: 71 }, { offset_days: -71 }, { length_days: 0 }, { length_days: 32 }]) {
      expect(holidayRuleReadable({ ...fixed, ...over })).toBe(false);
    }
    expect(holidayRuleReadable({ ...fixed, length_days: 31, offset_days: -70 })).toBe(true);
  });
  it("refuses an unreadable start or end on any kind", () => {
    expect(holidayRuleReadable({ ...fixed, start: { month: 13, day: 1 } })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, end: { month: 1, day: 0 } })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, end: null })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, start: { month: 1, day: 1 }, end: { month: 1, day: 2 } })).toBe(true);
  });
  it("requires the fields each kind needs", () => {
    expect(holidayRuleReadable({ ...fixed, day: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, month: undefined })).toBe(false);
    const nth = { ...fixed, kind: "nth_weekday", day: undefined, month: 11, week: 4, weekday: 4 };
    expect(holidayRuleReadable({ ...nth, month: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...nth, weekday: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...nth, week: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...nth, week: 0 })).toBe(false);
    expect(holidayRuleReadable({ id: "e", label: "Easter", kind: "easter", even_years: "a", odd_years: "b" })).toBe(false);
    const range = { id: "w", label: "Winter", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: "a", odd_years: "b" };
    expect(holidayRuleReadable({ ...range, start: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...range, end: undefined })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, kind: "lunar" })).toBe(false);
    expect(holidayRuleReadable({ ...range, kind: "lunar" })).toBe(false);
    // A field the kind does not use is still bounded.
    expect(holidayRuleReadable({ ...range, month: 13 })).toBe(false);
    expect(holidayRuleReadable({ ...range, day: 32 })).toBe(false);
    expect(holidayRuleReadable({ id: "e", label: "Easter", kind: "easter", offset_days: 0, day: 0, even_years: "a", odd_years: "b" })).toBe(false);
    expect(holidayRuleReadable({ ...fixed, kind: undefined })).toBe(false);
  });
});

describe("holiday proposal limits", () => {
  const rule = (i, over = {}) => ({ id: `r${i}`, label: `Rule ${i}`, kind: "fixed", month: 1, day: 1 + (i % 28), even_years: "a", odd_years: "b", ...over });
  it("allows exactly MAX rules and refuses one more", () => {
    const forty = Array.from({ length: 40 }, (_, i) => rule(i));
    expect(holidayRulesBlocker(forty)).toBeNull();
    expect(holidayRulesBlocker([...forty, rule(40)])).toBe("A holiday schedule can hold at most 40 entries.");
  });
  it("allows an 80-character name and refuses 81", () => {
    expect(holidayRulesBlocker([rule(1, { label: "x".repeat(80) })])).toBeNull();
    expect(holidayRulesBlocker([rule(1, { label: "x".repeat(81) })])).toBe(`"${"x".repeat(81)}" is too long a name.`);
  });
  it("needs only one of the two years to name someone", () => {
    expect(holidayRulesBlocker([rule(1, { odd_years: null })])).toBeNull();
    expect(holidayRulesBlocker([rule(1, { even_years: null })])).toBeNull();
    expect(holidayRulesBlocker([rule(1, { even_years: null, odd_years: null })])).toBe("Choose who has Rule 1, or untick it.");
  });
  it("refuses a range with either end unreal", () => {
    const range = (start, end) => rule(1, { kind: "range", month: undefined, day: undefined, start, end });
    expect(holidayRulesBlocker([range({ month: 12, day: 20 }, { month: 1, day: 3 })])).toBeNull();
    expect(holidayRulesBlocker([range({ month: 2, day: 30 }, { month: 3, day: 3 })])).toBe("Rule 1 needs a real start and end date.");
    expect(holidayRulesBlocker([range({ month: 2, day: 20 }, { month: 2, day: 30 })])).toBe("Rule 1 needs a real start and end date.");
  });
  it("is null when any party is missing or both parties are the same person", () => {
    const terms = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: [rule(1)] };
    expect(holidayProposalTerms(terms)).not.toBeNull();
    expect(holidayProposalTerms({ ...terms, child_id: "" })).toBeNull();
    expect(holidayProposalTerms({ ...terms, parent_a_id: "" })).toBeNull();
    expect(holidayProposalTerms({ ...terms, parent_b_id: "" })).toBeNull();
    expect(holidayProposalTerms({ ...terms, parent_b_id: "mom" })).toBeNull();
  });
  it("leaves out fields the rule does not carry, rather than writing them as undefined", () => {
    expect(Object.keys(cleanHolidayRule({ id: "x", label: "X", kind: "fixed", month: 1, day: 1, even_years: "a", odd_years: "b" })))
      .toEqual(["id", "label", "kind", "month", "day", "even_years", "odd_years"]);
  });
  it("finds an odd-year-only rule's next occurrence", () => {
    const rule = { id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: null, odd_years: "b" };
    expect(nextHolidayOccurrence([rule], { a: "mom", b: "dad" }, 0, "2026-07-05")).toEqual({ start: "2027-07-04", parent_id: "dad" });
  });
  it("drops empty-string fields from a cleaned rule but keeps zero", () => {
    expect(cleanHolidayRule({ id: "e", label: "Easter", kind: "easter", offset_days: 0, exchange_time: "", even_years: "a" }))
      .toEqual({ id: "e", label: "Easter", kind: "easter", offset_days: 0, even_years: "a", odd_years: null });
  });
});

describe("holidayForDate", () => {
  const doc = (rules) => ({ child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: JSON.stringify(rules) });
  const july4 = { id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: "b" };
  it("names the parent by the year's parity", () => {
    expect(holidayForDate(doc([july4]), "2026-07-04").parent_id).toBe("mom");
    expect(holidayForDate(doc([july4]), "2027-07-04").parent_id).toBe("dad");
    expect(holidayForDate(doc([july4]), "2026-07-05")).toBeNull();
  });
  it("leaves the day alone in a year the rule names nobody", () => {
    expect(holidayForDate(doc([{ ...july4, odd_years: null }]), "2027-07-04")).toBeNull();
  });
  it("lets the shorter span win, in either order", () => {
    const winter = { id: "w", label: "Winter break", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: "a", odd_years: "a" };
    const xmas = { id: "x", label: "Christmas Day", kind: "fixed", month: 12, day: 25, even_years: "b", odd_years: "b" };
    for (const rules of [[winter, xmas], [xmas, winter]]) {
      expect(holidayForDate(doc(rules), "2026-12-25").parent_id).toBe("dad");
      expect(holidayForDate(doc(rules), "2026-12-26").parent_id).toBe("mom");
    }
  });
  it("leaves a day to the rotation when its most specific rule names nobody", () => {
    const winter = { id: "w", label: "Winter break", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: "a", odd_years: "a" };
    const xmas = { id: "x", label: "Christmas Day", kind: "fixed", month: 12, day: 25, even_years: null, odd_years: "b" };
    for (const rules of [[winter, xmas], [xmas, winter]]) {
      expect(holidayForDate(doc(rules), "2026-12-25")).toBeNull();
      expect(holidayForDate(doc(rules), "2026-12-24").rule.label).toBe("Winter break");
      expect(holidayForDate(doc(rules), "2027-12-25").parent_id).toBe("dad");
    }
  });
  it("keeps a span crossing New Year with the year it started in", () => {
    const winter = { id: "w", label: "Winter break", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: "a", odd_years: "b" };
    expect(holidayForDate(doc([winter]), "2027-01-02").parent_id).toBe("mom");
    expect(holidayForDate(doc([winter]), "2027-01-04")).toBeNull();
  });
  it("breaks a tie between equal spans in favour of the later rule", () => {
    const a = { id: "a", label: "First", kind: "fixed", month: 12, day: 25, even_years: "a", odd_years: "a" };
    const b = { id: "b", label: "Second", kind: "fixed", month: 12, day: 25, even_years: "b", odd_years: "b" };
    expect(holidayForDate(doc([a, b]), "2026-12-25")).toEqual({ parent_id: "dad", rule: b });
    expect(holidayForDate(doc([b, a]), "2026-12-25")).toEqual({ parent_id: "mom", rule: a });
  });
  it("measures a span by its length, not where it sits in the year", () => {
    // The short span starts later than the long one: a winner chosen by
    // start + end (or by start) would pick the long one.
    const long = { id: "advent", label: "Advent", kind: "range", start: { month: 12, day: 1 }, end: { month: 12, day: 25 }, even_years: "a", odd_years: "a" };
    const short = { id: "xmas", label: "Christmas", kind: "range", start: { month: 12, day: 24 }, end: { month: 12, day: 26 }, even_years: "b", odd_years: "b" };
    for (const rules of [[long, short], [short, long]]) {
      expect(holidayForDate(doc(rules), "2026-12-25")).toEqual({ parent_id: "dad", rule: short });
      expect(holidayForDate(doc(rules), "2026-12-23")).toEqual({ parent_id: "mom", rule: long });
    }
  });
  it("skips a rule with no occurrence this year instead of failing", () => {
    // February 2026 has no fifth Monday; 2027 neither (it starts on a Monday,
    // but has 28 days). The other rule still resolves.
    const fifthMonday = { id: "m5", label: "Fifth Monday", kind: "nth_weekday", month: 2, week: 5, weekday: 1, even_years: "a", odd_years: "a" };
    expect(holidayForDate(doc([fifthMonday, july4]), "2026-07-04")).toEqual({ parent_id: "mom", rule: july4 });
    expect(holidayForDate(doc([fifthMonday]), "2026-02-23")).toBeNull();
  });
  it("is null for no document and for unreadable rules", () => {
    expect(holidayForDate(null, "2026-07-04")).toBeNull();
    expect(holidayForDate({ ...doc([]), rules: "nope" }, "2026-07-04")).toBeNull();
    expect(parseHolidayRules("nope")).toEqual([]);
  });
});

describe("calendar with a holiday schedule", () => {
  const WEEKS = JSON.stringify([...Array(7).fill("a"), ...Array(7).fill("b")]);
  const sch = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", pattern: "alternating_weeks", cycle: WEEKS, cycle_length: 14, anchor_date: "2026-03-02" };
  const holiday = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad",
    rules: JSON.stringify([{ id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: "a" }]) };
  it("puts the holiday above the rotation for today and the future", () => {
    expect(effectiveForDate(sch, [], "2026-07-04").parent_id).toBe("dad");
    expect(effectiveForDate(sch, [], "2026-07-04", holiday)).toMatchObject({ parent_id: "mom", source: "holiday", label: "Independence Day" });
  });
  it("puts a locked swap above the holiday", () => {
    const swap = [{ id: "s", child_id: "kid", start_date: "2026-07-04", end_date: "2026-07-04", parent_id: "dad", created_at: "t", signers: ["dad", "mom"] }];
    expect(effectiveForDate(sch, swap, "2026-07-04", holiday)).toMatchObject({ parent_id: "dad", source: "override" });
  });
  it("ignores another child's holiday schedule", () => {
    expect(effectiveForDate(sch, [], "2026-07-04", { ...holiday, child_id: "other" }).source).toBe("schedule");
  });
  it("reads a past holiday from the record, not from the rules in force now", () => {
    const record = new Map([["2026-07-04", { parent_id: "mom", source: "holiday", subtitle: "Independence Day · with Mom" }]]);
    expect(calendarCell(sch, [], record, "2026-07-04", "2026-08-01", null)).toMatchObject({ parent_id: "mom", source: "holiday" });
  });
});

describe("holiday proposals", () => {
  const rule = { id: "july4", label: "Independence Day", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: "b" };
  it("describes each rule kind in words", () => {
    const preset = (id) => HOLIDAY_PRESETS.find((p) => p.id === id);
    expect(describeHolidayRule(preset("thanksgiving"))).toBe("the fourth Thursday of November, for 4 days");
    expect(describeHolidayRule(preset("memorial-day"))).toBe("the last Monday of May");
    expect(describeHolidayRule(preset("easter"))).toBe("2 days before Easter Sunday, for 3 days");
    expect(describeHolidayRule(preset("winter-break"))).toBe("December 20 to January 3");
    expect(describeHolidayRule(rule)).toBe("July 4");
    // Worded as the hub's report words it: a leap day lands on the 28th otherwise.
    expect(describeHolidayRule({ ...rule, month: 2, day: 29 })).toBe("the last day of February");
  });
  it("finds the next occurrence and who has it, skipping years the rule names nobody", () => {
    const parties = { a: "mom", b: "dad" };
    expect(nextHolidayOccurrence([rule], parties, 0, "2026-07-05")).toEqual({ start: "2027-07-04", parent_id: "dad" });
    expect(nextHolidayOccurrence([{ ...rule, odd_years: null }], parties, 0, "2026-07-05")).toEqual({ start: "2028-07-04", parent_id: "mom" });
    expect(nextHolidayOccurrence([rule], parties, 0, "2026-07-04").start).toBe("2026-07-04");
    expect(nextHolidayOccurrence([rule], parties, 1, "2026-07-04")).toBeNull();
  });
  it("names only the days a rule wins when a shorter rule overrides part of it", () => {
    const winter = { id: "winter", label: "Winter break", kind: "range", start: { month: 12, day: 20 }, end: { month: 1, day: 3 }, even_years: "a", odd_years: "b" };
    const eve = { id: "eve", label: "Christmas Eve", kind: "fixed", month: 12, day: 20, length_days: 2, even_years: "b", odd_years: "a" };
    const parties = { a: "mom", b: "dad" };
    const holiday = { rules: JSON.stringify([winter, eve]), parent_a_id: "mom", parent_b_id: "dad" };
    // Dec 20-21 are Christmas Eve's (shorter wins), so winter break starts the 22nd.
    expect(nextHolidayOccurrence([winter, eve], parties, 1, "2026-10-16")).toEqual({ start: "2026-12-20", parent_id: "dad" });
    expect(nextHolidayOccurrence([winter, eve], parties, 0, "2026-10-16")).toEqual({ start: "2026-12-22", parent_id: "mom" });
    // Agrees with the day resolver on every day it names.
    expect(holidayForDate(holiday, "2026-12-20").rule.id).toBe("eve");
    expect(holidayForDate(holiday, "2026-12-22").rule.id).toBe("winter");
    // A day already under way counts from today.
    expect(nextHolidayOccurrence([winter, eve], parties, 0, "2026-12-25").start).toBe("2026-12-25");
    // Two rules sharing an id are still two rules.
    const twin = { ...eve, id: "winter" };
    expect(nextHolidayOccurrence([winter, twin], parties, 0, "2026-10-16").start).toBe("2026-12-22");
  });
  it("strips editor bookkeeping from the agreed document", () => {
    expect(cleanHolidayRule({ ...rule, on: true, same: true })).toEqual(rule);
    expect(cleanHolidayRule({ id: "x", label: "X", kind: "fixed", month: 1, day: 1, even_years: "a" }).odd_years).toBeNull();
  });
  it("says why a list cannot be proposed", () => {
    expect(holidayRulesBlocker([])).toMatch(/at least one/);
    expect(holidayRulesBlocker([{ ...rule, even_years: null, odd_years: null }])).toMatch(/who has/);
    expect(holidayRulesBlocker([rule, rule])).toMatch(/twice/);
    expect(holidayRulesBlocker([{ ...rule, month: 2, day: 30 }])).toMatch(/real date/);
    expect(holidayRulesBlocker([{ ...rule, label: " " }])).toMatch(/name/);
    expect(holidayRulesBlocker(Array.from({ length: 41 }, (_, i) => ({ ...rule, id: `r${i}` })))).toMatch(/at most 40/);
    expect(holidayRulesBlocker([rule])).toBeNull();
  });
  it("reads a rule only where the hub's schema would", () => {
    const easter = { id: "e", label: "Easter", kind: "easter", offset_days: 0, even_years: "a", odd_years: "b" };
    expect(parseHolidayRules([rule, easter])).toHaveLength(2);
    // Each of these the hub refuses at the lock, so none may be drawn as sound.
    const { offset_days: _offset, ...noOffset } = easter;
    const { odd_years: _odd, ...noOddKey } = rule;
    for (const bad of [
      noOffset, noOddKey,
      { ...rule, id: "" }, { ...rule, id: "x".repeat(65) }, { ...rule, label: "x".repeat(81) },
      { ...rule, even_years: "constructor" }, { ...rule, exchange_time: "6pm" }, { ...rule, week: 9 },
    ]) {
      expect(parseHolidayRules([rule, bad]), JSON.stringify(bad)).toEqual([]);
      expect(holidayRulesBlocker([bad]), JSON.stringify(bad)).not.toBeNull();
    }
    expect(parseHolidayRules([{ ...rule, exchange_time: "18:00", length_days: 2 }])).toHaveLength(1);
  });
  it("lets an empty schedule be proposed only to retire one in force", () => {
    expect(holidayRulesBlocker([])).toMatch(/at least one/);
    expect(holidayRulesBlocker([], { retiring: true })).toBeNull();
    const base = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: [] };
    expect(holidayProposalTerms(base)).toBeNull();
    expect(holidayProposalTerms({ ...base, base_version_id: "h1" })).toMatchObject({ rules: "[]", base_version_id: "h1" });
    // A retired schedule is still the base the next proposal names, and there
    // is nothing left to end: the caller that knows this says so.
    expect(holidayProposalTerms({ ...base, base_version_id: "h1", retiring: false })).toBeNull();
    expect(holidayProposalTerms({ ...base, base_version_id: "h1", retiring: true })).toMatchObject({ rules: "[]" });
  });

  it("refuses an exchange time the hub would refuse", () => {
    const rule = { id: "x", label: "X", kind: "fixed", month: 7, day: 4, even_years: "a", odd_years: "b" };
    for (const bad of ["24:00", "09:99", "9:00"]) expect(holidayRulesBlocker([{ ...rule, exchange_time: bad }]), bad).not.toBeNull();
    expect(holidayRulesBlocker([{ ...rule, exchange_time: "23:59" }])).toBeNull();
  });

  it("does not default Mother's Day or Father's Day to either parent", () => {
    for (const id of ["mothers-day", "fathers-day"]) {
      expect(HOLIDAY_PRESETS.find((p) => p.id === id).on, id).toBe(false);
    }
  });

  it("builds proposal terms only from a complete proposal", () => {
    const base = { child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: [{ ...rule, on: true }] };
    expect(holidayProposalTerms(base)).toEqual({ child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: JSON.stringify([rule]), rationale: null, base_version_id: null });
    expect(holidayProposalTerms({ ...base, parent_b_id: "mom" })).toBeNull();
    expect(holidayProposalTerms({ ...base, rules: [] })).toBeNull();
  });
  it("every preset is a rule the hub's schema accepts once a parent is chosen", () => {
    for (const p of HOLIDAY_PRESETS) {
      const cleaned = cleanHolidayRule({ ...p, even_years: "a", odd_years: "b" });
      expect(holidayRulesBlocker([cleaned]), p.id).toBeNull();
      expect(holidaySpan(cleaned, 2026), p.id).not.toBeNull();
      expect(Object.keys(cleaned)).not.toContain("on");
    }
    expect(new Set(HOLIDAY_PRESETS.map((p) => p.id)).size).toBe(HOLIDAY_PRESETS.length);
  });
});

describe("mergeHolidayVersion", () => {
  const amendment = { id: "h1", child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", rules: "[1]", proposed_by: "mom", created_at: "t" };
  it("is a draft with the amendment's terms before the hub has an agreement row", () => {
    expect(mergeHolidayVersion(amendment, undefined)).toMatchObject({ status: "draft", rules: "[1]", household_a_agreed: 0 });
  });
  it("takes the frozen terms once the hub has written them", () => {
    const merged = mergeHolidayVersion(amendment, { id: "h1", status: "agreed", rules: "[2]", child_id: "kid", parent_a_id: "mom", parent_b_id: "dad", household_a_agreed: 1, household_b_agreed: 1, agreed_at: "2026-01-01T00:00:00Z" });
    expect(merged).toMatchObject({ status: "agreed", rules: "[2]", household_a_agreed: 1, household_b_agreed: 1, agreed_at: "2026-01-01T00:00:00Z" });
  });
  it("keeps the amendment's terms while the agreement row has none yet", () => {
    expect(mergeHolidayVersion(amendment, { id: "h1", status: "pending", child_id: "kid", rules: null }).rules).toBe("[1]");
  });
});

// ── Journal photos and notes ─────────────────────────────────────────────────
import { photosByEntry, journalNotes } from "../src/logic.js";

describe("photosByEntry", () => {
  it("groups photos under their entry in the order they were added", () => {
    const photos = [
      { id: "p2", entry_id: "e1", created_at: "2026-03-02T10:05:00Z" },
      { id: "p1", entry_id: "e1", created_at: "2026-03-02T10:00:00Z" },
      { id: "p3", entry_id: "e9", created_at: "2026-03-01T09:00:00Z" },
    ];
    const map = photosByEntry(photos);
    expect(map.get("e1").map((p) => p.id)).toEqual(["p1", "p2"]);
    // An entry retention has removed still groups its photos; the caller
    // simply has no entry to show them under.
    expect(map.get("e9").map((p) => p.id)).toEqual(["p3"]);
    expect(map.get("none")).toBeUndefined();
    expect(photosByEntry(null).size).toBe(0);
  });
});

describe("journalNotes", () => {
  it("lists only the general notes, newest day first, then latest written first", () => {
    const log = [
      { id: "a", kind: "exchange_late", day: "2026-03-05", created_at: "2026-03-05T18:00:00Z" },
      { id: "b", kind: "note", day: "2026-03-01", created_at: "2026-03-01T20:00:00Z" },
      { id: "c", kind: "note", day: "2026-03-04", created_at: "2026-03-04T08:00:00Z" },
      { id: "d", kind: "note", day: "2026-03-04", created_at: "2026-03-04T21:00:00Z" },
      { id: "e", kind: "child_with", day: "2026-03-06", created_at: "2026-03-06T08:00:00Z" },
    ];
    expect(journalNotes(log).map((e) => e.id)).toEqual(["d", "c", "b"]);
    expect(journalNotes(undefined)).toEqual([]);
  });
});

// ── Edges pinned by mutation testing ────────────────────────────────────────
describe("custodyKeyForDate without an anchor", () => {
  it("resolves nobody for a missing schedule or anchor", () => {
    expect(custodyKeyForDate(null, "2026-01-05")).toBeNull();
    expect(custodyKeyForDate(undefined, "2026-01-05")).toBeNull();
    expect(custodyKeyForDate(schedule({ anchor_date: null }), "2026-01-05")).toBeNull();
    expect(custodyKeyForDate(schedule({ anchor_date: "" }), "2026-01-19")).toBeNull();
  });
});

describe("weekday-specific cycle names", () => {
  const midweek = CYCLE_PRESETS.find((p) => p.key === "every_other_weekend_midweek");
  it("names the midweek preset with the nights its anchor gives it", () => {
    expect(nameForCycle(midweek.cycle, "2026-03-02")).toBe("Every other weekend plus a midweek night (Wed, Fri–Sat)");
  });
  it("says nothing without an anchor to place the nights", () => {
    expect(nameForCycle(midweek.cycle, "")).toBeNull();
    expect(nameForCycle(midweek.cycle, undefined)).toBeNull();
  });
  it("finds the visiting weekdays only from a whole YYYY-MM-DD anchor", () => {
    expect(visitingWeekdays(midweek.cycle, "2026-03-02")).toEqual([3, 5, 6]);
    for (const bad of ["", null, "2026-03-02x", "x2026-03-02", "03/02/2026"]) {
      expect(visitingWeekdays(midweek.cycle, bad)).toBeNull();
    }
    expect(visitingWeekdays([], "2026-03-02")).toBeNull();
    expect(visitingWeekdays(["a", "b"], "2026-03-02")).toBeNull();
  });
});

describe("swap checks on missing input", () => {
  it("asks a stalled swap with no dates to retry", () => {
    const stalled = { status: "pending", requester_agreed: 1, responder_agreed: 1, start_date: "2026-07-10", end_date: "2026-07-12" };
    expect(swapStallReason({ ...stalled, start_date: null, end_date: "2020-01-01" }, "2026-07-04")).toBe("retry");
    expect(swapStallReason({ ...stalled, start_date: "2020-01-01", end_date: "" }, "2026-07-04")).toBe("retry");
  });
  it("names a missing swap rather than throwing", () => {
    expect(swapPartyIssue(null, schedule())).toBe("There is no swap to check.");
    expect(swapPartyIssue(undefined, null)).toBe("There is no swap to check.");
  });
});

describe("calendarCell from the record", () => {
  const today = "2026-08-01";
  const cell = (row) => calendarCell(schedule(), [], new Map([["2026-07-04", row]]), "2026-07-04", today, null);
  it("labels a past holiday with its subtitle unless it was a handoff", () => {
    expect(cell({ parent_id: PA, source: "holiday", is_transition: 0, subtitle: "Independence Day" }))
      .toEqual({ parent_id: PA, source: "holiday", label: "Independence Day" });
    expect(cell({ parent_id: PA, source: "holiday", is_transition: 1, subtitle: "Handoff 5:00 PM" }))
      .toEqual({ parent_id: PA, source: "holiday", label: "" });
    expect(cell({ parent_id: null, source: "holiday", is_transition: 0 }))
      .toEqual({ parent_id: null, source: "holiday", label: "" });
  });
  it("shows an override or exception as a swap and anything else as the record", () => {
    expect(cell({ parent_id: PA, source: "override" })).toEqual({ parent_id: PA, source: "override" });
    expect(cell({ parent_id: PA, source: "exception" })).toEqual({ parent_id: PA, source: "override" });
    expect(cell({ parent_id: PA, source: "cycle" })).toEqual({ parent_id: PA, source: "record" });
  });
});

describe("monthBounds across the year end", () => {
  it("ends December on the 31st and November on the 30th", () => {
    expect(monthBounds(2026, 11)).toEqual({ first: "2026-12-01", last: "2026-12-31" });
    expect(monthBounds(2026, 10)).toEqual({ first: "2026-11-01", last: "2026-11-30" });
    expect(monthBounds(2028, 1)).toEqual({ first: "2028-02-01", last: "2028-02-29" });
  });
});

describe("mergeBlocks across a gap", () => {
  it("does not join the same parent's blocks across a missing day", () => {
    expect(mergeBlocks([
      { date: "2026-01-05", parent_id: PA },
      { date: "2026-01-07", parent_id: PA },
      { date: "2026-01-08", parent_id: PA },
      { date: "2026-01-09", parent_id: PB },
    ])).toEqual([
      { start: "2026-01-05", end: "2026-01-05", parent_id: PA },
      { start: "2026-01-07", end: "2026-01-08", parent_id: PA },
      { start: "2026-01-09", end: "2026-01-09", parent_id: PB },
    ]);
  });
});

describe("fmtExchangeTime bounds", () => {
  it("reads the last minute of the day and trims whitespace", () => {
    expect(fmtExchangeTime("23:59")).toBe("11:59 PM");
    expect(fmtExchangeTime("10:59")).toBe("10:59 AM");
    expect(fmtExchangeTime("  17:00 ")).toBe("5:00 PM");
    expect(fmtExchangeTime("7:05")).toBe("7:05 AM");
  });
  it("refuses extra characters at either end", () => {
    expect(fmtExchangeTime("x17:00")).toBe("");
    expect(fmtExchangeTime("17:00x")).toBe("");
    expect(fmtExchangeTime("17:000")).toBe("");
    expect(fmtExchangeTime("24:00")).toBe("");
    expect(fmtExchangeTime("12:60")).toBe("");
  });
});

describe("transition lists out of order", () => {
  const row = (child_id, day, is_transition = 1) => ({ child_id, day, is_transition });
  const days = [row("kid-1", "2026-01-26"), row("kid-2", "2026-01-19"), row("kid-1", "2026-01-19"),
    row("kid-1", "2026-01-12"), row("kid-1", "2026-01-13", 0)];

  it("nextTransition keeps the first of two handoffs on the same day", () => {
    expect(nextTransition(days, "2026-01-14")).toBe(days[1]);
    expect(nextTransition(days, "2026-01-14", "kid-1")).toBe(days[2]);
    expect(nextTransition(null, "2026-01-14")).toBeNull();
  });

  it("upcomingTransitions sorts, filters by child and limits", () => {
    expect(upcomingTransitions(days, "2026-01-12").map((r) => `${r.child_id}@${r.day}`))
      .toEqual(["kid-1@2026-01-12", "kid-2@2026-01-19", "kid-1@2026-01-19", "kid-1@2026-01-26"]);
    expect(upcomingTransitions(days, "2026-01-13", { childId: "kid-1" }).map((r) => r.day))
      .toEqual(["2026-01-19", "2026-01-26"]);
    expect(upcomingTransitions(days, "2026-01-01", { limit: 2 }).map((r) => r.day)).toEqual(["2026-01-12", "2026-01-19"]);
    expect(upcomingTransitions(null, "2026-01-01")).toEqual([]);
  });

  it("recentTransitions includes the first day of the window", () => {
    expect(recentTransitions(days, "2026-01-26").map((r) => r.day))
      .toEqual(["2026-01-26", "2026-01-19", "2026-01-19", "2026-01-12"]);
    expect(recentTransitions(days, "2026-01-27").map((r) => r.day)).toEqual(["2026-01-26", "2026-01-19", "2026-01-19"]);
    expect(recentTransitions(null, "2026-01-27")).toEqual([]);
  });

  it("groupNotesByTransition orders upcoming soonest first, then past most recent first", () => {
    const note = (id, note_date) => ({ id, child_id: "kid-1", note_date });
    const notes = [note("past-old", "2026-01-12"), note("future-far", "2026-01-26"), note("past-new", "2026-01-19"),
      note("today", "2026-01-19")];
    // Today is the 19th: its handoff is still upcoming.
    const { groups } = groupNotesByTransition(notes, days, "2026-01-19");
    expect(groups.map((g) => [g.transition.day, g.isUpcoming, g.notes.map((n) => n.id)])).toEqual([
      ["2026-01-19", true, ["past-new", "today"]],
      ["2026-01-26", true, ["future-far"]],
      ["2026-01-12", false, ["past-old"]],
    ]);
    const later = groupNotesByTransition(notes, days, "2026-01-27").groups;
    expect(later.map((g) => [g.transition.day, g.isUpcoming])).toEqual([
      ["2026-01-26", false], ["2026-01-19", false], ["2026-01-12", false],
    ]);
  });
});

describe("holiday presets offered ticked", () => {
  it("ticks exactly the holidays a schedule usually names", () => {
    expect(HOLIDAY_PRESETS.filter((p) => p.on).map((p) => p.id)).toEqual([
      "easter", "independence-day", "halloween", "thanksgiving", "christmas-eve", "christmas-day",
    ]);
  });
  it("offers Mother's and Father's Day to the same parent every year", () => {
    expect(HOLIDAY_PRESETS.filter((p) => p.same).map((p) => p.id)).toEqual(["mothers-day", "fathers-day"]);
  });
});

describe("fmtHandoffDay with no today", () => {
  it("dates the day in full rather than guessing it is this week", () => {
    expect(fmtHandoffDay("2026-10-16", null, "en-US")).toBe("Fri, Oct 16, 2026");
    expect(fmtHandoffDay("2026-10-16", "", "en-US")).toBe("Fri, Oct 16, 2026");
  });
});

describe("soleCoParentCandidate without a current member", () => {
  it("offers nobody", () => {
    const adults = [{ id: "other", hasLogin: true }];
    expect(soleCoParentCandidate(adults, null)).toBeNull();
    expect(soleCoParentCandidate(adults, "")).toBeNull();
  });
});

describe("exchangeOutcome inputs it must ignore", () => {
  const e = (id, kind, by, at, extra = {}) => ({ id, child_id: "kid", day: "2026-10-01", kind, created_by: by, created_at: at, ...extra });
  it("is exactly empty when unrecorded", () => {
    expect(exchangeOutcome(null, "kid", "2026-10-01")).toEqual({
      state: "unrecorded", entries: [], responses: [], standing: [], current: [], acknowledged: false,
    });
  });
  it("reads only that child's entries on that day", () => {
    const log = [e("1", "exchange_late", "a", "t1"),
      { ...e("2", "exchange_missed", "b", "t2"), day: "2026-10-02" },
      { ...e("3", "exchange_missed", "b", "t3"), child_id: "sibling" }];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.state).toBe("exchange_late");
    expect(o.entries.map((x) => x.id)).toEqual(["1"]);
  });
  it("takes each author's latest entry by time, not by list order", () => {
    const log = [e("2", "exchange_late", "a", "t2"), e("1", "exchange_as_planned", "a", "t1")];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.state).toBe("exchange_late");
    expect(o.standing.map((x) => x.id)).toEqual(["2"]);
  });
  it("counts only acknowledgements and disputes of an outcome entry as responses", () => {
    const log = [e("1", "exchange_late", "a", "t1"),
      e("2", "comment", "b", "t2", { responds_to_id: "1" }),
      e("3", "acknowledge", "b", "t3", { responds_to_id: "elsewhere" }),
      e("4", "child_with", "b", "t4", { responds_to_id: "1", parent_id: "pa" })];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.responses).toEqual([]);
    expect(o.current).toEqual([]);
    expect(o.state).toBe("exchange_late");
    expect(o.acknowledged).toBe(false);
  });
  it("keeps an author's answer to their own entry on the record but lets it settle nothing", () => {
    const log = [e("1", "exchange_late", "a", "t1"), e("2", "acknowledge", "a", "t2", { responds_to_id: "1" })];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.responses.map((x) => x.id)).toEqual(["2"]);
    expect(o.current).toEqual([]);
    expect(o.acknowledged).toBe(false);
  });
  it("takes the other parent at their latest answer by time, not by list order", () => {
    const base = e("1", "exchange_late", "a", "t1");
    const ack = e("3", "acknowledge", "b", "t3", { responds_to_id: "1" });
    const dispute = e("2", "dispute", "b", "t2", { responds_to_id: "1" });
    const o = exchangeOutcome([base, ack, dispute], "kid", "2026-10-01");
    expect(o.state).toBe("exchange_late");
    expect(o.acknowledged).toBe(true);
    expect(o.current.map((x) => x.id)).toEqual(["3"]);
  });
  it("drops an acknowledgement of a replaced entry, even one making the same claim", () => {
    const log = [e("1", "exchange_late", "a", "t1"), e("2", "acknowledge", "b", "t2", { responds_to_id: "1" }),
      e("3", "exchange_late", "a", "t3")];
    const o = exchangeOutcome(log, "kid", "2026-10-01");
    expect(o.current).toEqual([]);
    expect(o.acknowledged).toBe(false);
  });
});

describe("actualParentForDay inputs it must ignore", () => {
  const f = (id, extra = {}) => ({ id, child_id: "kid", day: "2026-10-03", kind: "child_with", parent_id: "pa", created_by: "a", created_at: id, ...extra });
  it("reads only child_with facts that name a parent, for that child and day", () => {
    expect(actualParentForDay([f("1", { kind: "exchange_late" })], "kid", "2026-10-03")).toBeNull();
    expect(actualParentForDay([f("1", { parent_id: null })], "kid", "2026-10-03")).toBeNull();
    expect(actualParentForDay([f("1", { child_id: "sibling" })], "kid", "2026-10-03")).toBeNull();
    expect(actualParentForDay([f("1", { day: "2026-10-04" })], "kid", "2026-10-03")).toBeNull();
    expect(actualParentForDay(null, "kid", "2026-10-03")).toBeNull();
    const one = f("1");
    expect(actualParentForDay([one], "kid", "2026-10-03")).toEqual({ parent_id: "pa", disputed: false, entries: [one] });
  });
});

describe("parentingTimeSummary rows it must ignore", () => {
  it("skips other children, other months and unassigned days", () => {
    const days = [
      { child_id: "kid", day: "2026-10-01", parent_id: "pa" },
      { child_id: "kid", day: "2026-10-02", parent_id: null },
      { child_id: "sibling", day: "2026-10-03", parent_id: "pb" },
      { child_id: "kid", day: "2026-11-01", parent_id: "pb" },
    ];
    const s = parentingTimeSummary(days, [], "kid", "2026-10");
    expect([...s.byParent.entries()]).toEqual([["pa", { planned: 1, recorded: 1 }]]);
    expect(s).toMatchObject({ recorded: 0, disputed: 0 });
  });
});

describe("mergeScheduleVersion field by field", () => {
  const amendment = { id: "row", child_id: "kid", pattern: "custom", cycle: '["a","b"]', anchor_date: "2026-03-02", household_b_id: "hh-row" };
  it("binds on any one frozen term column", () => {
    // Only `pattern` frozen: still bound, so the amendment's anchor does not leak through.
    const merged = mergeScheduleVersion(amendment, { status: "pending", pattern: "alternating_weeks", cycle: null, anchor_date: null });
    expect(merged.pattern).toBe("alternating_weeks");
    expect(merged.anchor_date).toBeNull();
    expect(merged.cycle).toBeNull();
  });
  it("takes the agreement's id and seat over the amendment's, and falls back in order", () => {
    expect(mergeScheduleVersion(amendment, { id: "ag", status: "pending", household_b_id: "hh-ag" }))
      .toMatchObject({ id: "ag", household_b_id: "hh-ag" });
    expect(mergeScheduleVersion(amendment, { status: "pending" })).toMatchObject({ id: "row", household_b_id: "hh-row" });
    expect(mergeScheduleVersion({ id: "row" }, { status: "pending" }).household_b_id).toBeNull();
  });
  it("carries countersigned_at, null when absent", () => {
    expect(mergeScheduleVersion(amendment, { status: "agreed", countersigned_at: "2026-03-05T00:00:00Z" }).countersigned_at)
      .toBe("2026-03-05T00:00:00Z");
    expect(mergeScheduleVersion(amendment, { status: "agreed" }).countersigned_at).toBeNull();
  });
});

describe("snapshots of a missing version", () => {
  it("are all nulls rather than a throw", () => {
    expect(Object.values(scheduleSnapshot(undefined)).every((v) => v === null)).toBe(true);
    expect(Object.keys(scheduleSnapshot(null))).toHaveLength(14);
    expect(holidaySnapshot(undefined)).toEqual({
      proposed_by: null, child_id: null, parent_a_id: null, parent_b_id: null, rules: null, rationale: null, base_version_id: null,
    });
  });
  it("copies exactly the holiday snapshot columns, nulling the missing ones", () => {
    expect(holidaySnapshot({ child_id: "kid", rules: "[]", rationale: "", extra: "dropped", parent_a_id: undefined })).toEqual({
      proposed_by: null, child_id: "kid", parent_a_id: null, parent_b_id: null, rules: "[]", rationale: "", base_version_id: null,
    });
  });
});

describe("mergeHolidayVersion field by field", () => {
  const amendment = { id: "row", household_b_id: "hh-row", rules: "[]" };
  it("takes the agreement's id and seat over the amendment's, and falls back in order", () => {
    expect(mergeHolidayVersion(amendment, { id: "ag", status: "pending", household_b_id: "hh-ag" }))
      .toMatchObject({ id: "ag", household_b_id: "hh-ag" });
    expect(mergeHolidayVersion(amendment, { status: "pending" })).toMatchObject({ id: "row", household_b_id: "hh-row" });
    expect(mergeHolidayVersion({ id: "row" }, { status: "pending" }).household_b_id).toBeNull();
    expect(mergeHolidayVersion({ id: "row" }).household_b_id).toBeNull();
  });
  it("carries countersigned_at, null when absent", () => {
    expect(mergeHolidayVersion(amendment, { status: "agreed", countersigned_at: "2026-03-05T00:00:00Z" }).countersigned_at)
      .toBe("2026-03-05T00:00:00Z");
    expect(mergeHolidayVersion(amendment, { status: "agreed" }).countersigned_at).toBeNull();
  });
});

describe("signature and stance edges", () => {
  const version = { proposed_by: PA, parent_a_id: PA, parent_b_id: PB, household_a_agreed: 1, household_b_agreed: 0 };
  it("names the parent who has not signed a one-signature version", () => {
    expect(unilateralStance(version, PA)).toBe("signer");
    expect(unilateralStance(version, PB)).toBe("unsigned_parent");
    expect(unilateralStance({ ...version, proposed_by: PB }, PA)).toBe("unsigned_parent");
    expect(unilateralStance(version, "step-parent")).toBeNull();
    expect(unilateralStance({ ...version, household_b_agreed: 1 }, PB)).toBeNull();
  });
  it("reads a missing version as one signature", () => {
    expect(versionSignatures(null)).toBe("one");
    expect(versionSignatures({ household_a_agreed: 1 })).toBe("one");
  });
  it("amendmentStance: nothing to sign, and both already signed", () => {
    expect(amendmentStance(null, PA)).toBe("unsigned");
    const both = { proposed_by: PA, household_a_agreed: 1, household_b_agreed: 1 };
    expect(amendmentStance(both, PA)).toBe("unsigned");
    expect(amendmentStance(both, PB)).toBe("unsigned");
  });
  it("a draft can be signed like a pending amendment, an agreed one cannot", () => {
    const draft = { status: "draft", proposed_by: PA, household_a_agreed: 0, household_b_agreed: 0 };
    expect(canSignAmendment(draft, PA)).toBe(true);
    expect(canSignAmendment({ ...draft, status: "pending" }, PA)).toBe(true);
    expect(canSignAmendment({ ...draft, status: "agreed" }, PA)).toBe(false);
    expect(canSignAmendment(null, PA)).toBe(false);
  });
});

describe("open amendments", () => {
  it("finds the newest pending or draft amendment for the child, whatever the list order", () => {
    const old = { id: "old", child_id: "kid", status: "pending", created_at: "2026-01-01T00:00:00Z" };
    const fresh = { id: "new", child_id: "kid", status: "draft", created_at: "2026-02-01T00:00:00Z" };
    const other = { id: "other", child_id: "sib", status: "draft", created_at: "2026-03-01T00:00:00Z" };
    expect(openAmendment([old, fresh, other], "kid").id).toBe("new");
    expect(openAmendment([fresh, old, other], "kid").id).toBe("new");
    expect(openAmendment([fresh], "kid").id).toBe("new");
    expect(openAmendment([{ ...old, status: "agreed" }], "kid")).toBeNull();
    expect(openAmendment(null, "kid")).toBeNull();
    expect(agreedVersion(null, "kid")).toBeNull();
  });
  it("orders a row with no created_at last", () => {
    const undated = { id: "undated", child_id: "kid", status: "pending" };
    const dated = { id: "dated", child_id: "kid", status: "pending", created_at: "2026-01-01T00:00:00Z" };
    expect(openAmendment([undated, dated], "kid").id).toBe("dated");
    expect(openAmendment([dated, undated], "kid").id).toBe("dated");
  });
});

describe("scheduleNoticeAudience without a login", () => {
  it("skips an admin who cannot sign in, and falls back to every other adult", () => {
    const me = { id: "me", role: "adult", isAdmin: true, hasLogin: true };
    const noLogin = { id: "ghost", role: "adult", isAdmin: true, hasLogin: false };
    const plain = { id: "plain", role: "adult", isAdmin: false, hasLogin: true };
    expect(scheduleNoticeAudience([me, noLogin, plain], "me")).toEqual(["ghost", "plain"]);
    expect(scheduleNoticeAudience(null, "me")).toEqual([]);
  });
});

describe("describeScheduleChange of the timezone", () => {
  it("names a change of timezone", () => {
    expect(describeScheduleChange(schedule({ timezone: "America/Denver" }), schedule({ timezone: "America/New_York" })))
      .toBe("the timezone custody days are counted in");
  });
});

describe("draft terms edges", () => {
  const draft = { child_id: "kid", parent_a_id: PA, parent_b_id: PB, pattern: "custom", cycle: '["a","b"]', anchor_date: "2026-03-02", timezone: "UTC" };
  it("keeps the rationale and base version, null when absent", () => {
    expect(scheduleProposalTerms({ ...draft, rationale: "school run", base_version_id: "v1" }, null))
      .toMatchObject({ rationale: "school run", base_version_id: "v1" });
    expect(scheduleProposalTerms(draft, null)).toMatchObject({ rationale: null, base_version_id: null });
  });
  it("has no terms and a reason for no draft", () => {
    expect(scheduleProposalTerms(null, "UTC")).toBeNull();
    expect(draftSendBlocker(null, null, "UTC")).toBe("There is no draft to send.");
  });
});
