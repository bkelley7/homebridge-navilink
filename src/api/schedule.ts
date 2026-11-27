/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview The weekly recirculation schedule, read so it can be written
 * back unchanged.
 *
 * The appliance has one flag, `weeklyControl`, that decides whether the
 * recirculation pump follows the weekly schedule (`1`) or runs all the time
 * (`2`). The NaviLink app shows it as a toggle. But the protocol has no
 * command that sets that flag alone: `0x02000006` carries the flag *and the
 * whole week's schedule* together. Sniffed from the app on an NPE2.
 *
 * So flipping the toggle means reading the schedule, changing nothing in it,
 * and sending it back with the new flag. Everything here exists to make
 * "changing nothing" certain. A schedule that does not parse exactly is
 * rejected, never repaired, because a repaired schedule written back is the
 * user's schedule silently rewritten.
 *
 * The read and the write spell the list differently, and order the days
 * differently:
 *
 * | | Key | Days |
 * | --- | --- | --- |
 * | Read answer (`res/weeklyschedule`) | `weeklySchdList`, plus `totalDayCount` | 1..7 |
 * | Write (`control/weeklyschedule`) | `weeklyScheduleList` | 7..1 |
 *
 * Both are accepted on the way in, and the write's spelling and order are what
 * {@link parseWeeklySchedule} returns, so a frame this plugin sends matches the
 * app's.
 */

/** One switching point in a day: at `hh:mm`, the pump turns on or off. */
export interface ScheduleSlot {
  /** Position within the day, from 1. */
  num: number
  hh: number
  mm: number
  /** `1` turns recirculation on at this time, `2` turns it off. */
  flag: number
}

/** One day of the schedule. */
export interface ScheduleDay {
  /** `1` to `7`. */
  day: number
  /** How many slots follow. Always equals `schdList.length` once validated. */
  schdCnt: number
  schdList: ScheduleSlot[]
}

/** A schedule answer that passed every check. */
export interface WeeklySchedule {
  channelNumber: number | undefined
  /** The enable flag as the schedule answer reported it, if it did. */
  weeklyControl: number | undefined
  /** Seven days, day 7 first, in exactly the shape the write expects. */
  days: ScheduleDay[]
}

/** Either a trustworthy schedule, or every reason it is not one. */
export type ParsedSchedule =
  | { ok: true; schedule: WeeklySchedule }
  | { ok: false; problems: string[] }

const DAYS_IN_WEEK = 7

/**
 * Read a weekly schedule out of a read answer or a write frame.
 *
 * Returns `ok: false` with every problem found, rather than the first, so a
 * log line says everything that was wrong at once. A single problem is enough
 * to refuse: see the file header.
 */
export function parseWeeklySchedule(frame: unknown): ParsedSchedule {
  const root = asRecord(frame)
  const body = asRecord(root?.response) ?? asRecord(asRecord(root?.request)?.control) ?? root
  // The read answer nests the channel: response.weeklySchedule.channel.
  const wrapper = asRecord(body?.weeklySchedule)
  const channel = asRecord(wrapper?.channel) ?? body
  const raw = channel?.weeklySchdList ?? channel?.weeklyScheduleList
  if (!Array.isArray(raw)) {
    return { ok: false, problems: ['no weekly schedule list in the frame'] }
  }

  const problems: string[] = []
  const totalDayCount = channel?.totalDayCount
  if (totalDayCount !== undefined && totalDayCount !== raw.length) {
    problems.push(`totalDayCount ${String(totalDayCount)} but ${raw.length} days listed`)
  }
  if (raw.length !== DAYS_IN_WEEK) {
    problems.push(`expected ${DAYS_IN_WEEK} days, got ${raw.length}`)
  }

  const seen = new Set<number>()
  const days: ScheduleDay[] = []
  raw.forEach((entry, index) => {
    const day = asRecord(entry)
    if (day === undefined) {
      problems.push(`entry ${index}: not an object`)
      return
    }
    const dayNumber = day.day
    if (!isIntegerIn(dayNumber, 1, DAYS_IN_WEEK)) {
      problems.push(`entry ${index}: day ${JSON.stringify(dayNumber)} is not 1-7`)
      return
    }
    if (seen.has(dayNumber)) {
      problems.push(`day ${dayNumber} repeated`)
      return
    }
    seen.add(dayNumber)
    if (!Array.isArray(day.schdList)) {
      problems.push(`day ${dayNumber}: no slot list`)
      return
    }
    if (day.schdCnt !== day.schdList.length) {
      problems.push(
        `day ${dayNumber}: schdCnt ${JSON.stringify(day.schdCnt)} but ${day.schdList.length} slots`,
      )
    }
    const slots: ScheduleSlot[] = []
    day.schdList.forEach((candidate, slotIndex) => {
      const slot = asRecord(candidate)
      if (
        slot === undefined
        || !isIntegerIn(slot.num, 1, 99)
        || !isIntegerIn(slot.hh, 0, 23)
        || !isIntegerIn(slot.mm, 0, 59)
        || !isIntegerIn(slot.flag, 1, 2)
      ) {
        problems.push(`day ${dayNumber} slot ${slotIndex}: unexpected ${JSON.stringify(candidate)}`)
        return
      }
      // Copied field by field, so nothing the appliance added rides along
      // into a frame we send, and the shape is exactly the app's.
      slots.push({ num: slot.num, hh: slot.hh, mm: slot.mm, flag: slot.flag })
    })
    days.push({ day: dayNumber, schdCnt: day.schdList.length, schdList: slots })
  })

  if (problems.length > 0) {
    return { ok: false, problems }
  }
  // Day 7 first, as the app writes it. Whole days move; no slot does.
  days.sort((a, b) => b.day - a.day)
  return {
    ok: true,
    schedule: {
      channelNumber: readInteger(wrapper?.channelNumber ?? channel?.channelNumber),
      weeklyControl: readInteger(channel?.weeklyControl),
      days,
    },
  }
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function readInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}
