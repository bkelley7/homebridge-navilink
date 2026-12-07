/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * What a client watching an NPE-240A2 sees while changes are made in the
 * NaviLink app, recorded with four listeners on separate connections (see
 * tests/fixtures/README.md). These are the observations docs/PROTOCOL.md
 * rests on for watching the app's commands and its answers.
 */

import { FOREIGN_COMMAND_REFRESH_MS } from '../../src/settings'
import { buildTopics, isAnswerToAnotherClient } from '../../src/api/topics'
import baseline from '../fixtures/npe-240a2.app-change.json'
import announced from '../fixtures/npe-240a2.app-change-announce.json'

interface Frame {
  t: number
  listeners: string[]
  topic: string
  clientID?: string
  command?: string
  mode?: string
  param?: number[]
  connection?: { status: number }
  status?: { powerStatus: number; DHWSettingTemp: number; weeklyControl: number }
}

const GATEWAY = 'cmd/2/navilink-a1b2c3d4e5f6/'
const APP = 'navilink-app-client'
const APP_STATUS = `cmd/2/200000/100000/${APP}/res/channelstatus`

/** The topics the plugin would use on this account, with its own client id. */
const topics = buildTopics({
  macAddress: 'a1b2c3d4e5f6',
  deviceType: 2,
  homeSeq: '200000',
  userSeq: '100000',
  clientId: 'homebridge',
})

const framesOf = (capture: { frames: unknown[] }): Frame[] => capture.frames as Frame[]

describe.each([
  ['with nothing announced', baseline],
  ['after announcing app-connection status 1', announced],
])('an NPE-240A2 gateway, %s', (_name, capture) => {
  const frames = framesOf(capture)

  it('was watched by all four listeners, every subscription granted', () => {
    for (const listener of capture.listeners) {
      expect(listener.granted).toEqual(listener.filters)
    }
  })

  it('sends no answer on its gateway prefix', () => {
    expect(frames.some((frame) => frame.topic.startsWith(`${GATEWAY}res/`))).toBe(false)
  })

  it("answers the app only on the app's own session topic, which the account-wide watch receives", () => {
    const answers = frames.filter((frame) => frame.topic.includes('/res/'))
    expect(answers.length).toBeGreaterThan(0)
    for (const answer of answers) {
      expect(answer.topic.startsWith(`cmd/2/200000/100000/${APP}/res/`)).toBe(true)
      expect(answer.listeners).toEqual(['D'])
    }
    const statuses = answers.filter((frame) => frame.topic === APP_STATUS)
    expect(statuses.length).toBeGreaterThan(0)
    for (const status of statuses) {
      expect(isAnswerToAnotherClient(topics, status.topic)).toBe(true)
    }
  })

  it("delivers the app's commands on control to a control subscriber only, never to control/#", () => {
    const commands = frames.filter((frame) => frame.topic === `${GATEWAY}control`)
    expect(commands.length).toBeGreaterThan(0)
    for (const command of commands) {
      expect(command.listeners).toEqual(['A', 'B'])
    }
  })
})

describe('the NPE-240A2 app-change capture', () => {
  const frames = framesOf(baseline)

  it('delivers a schedule write to a control/# subscriber only, never to control', () => {
    const writes = frames.filter((frame) => frame.topic === `${GATEWAY}control/weeklyschedule`)
    expect(writes).toHaveLength(2)
    for (const write of writes) {
      expect(write.listeners).toEqual(['A', 'C'])
    }
  })

  it("answers each power and temperature change with the new value, sooner than the plugin's own ask", () => {
    const changes = frames.filter((frame) => frame.topic === `${GATEWAY}control`)
    expect(changes.map((frame) => frame.mode)).toEqual(['power', 'power', 'DHWTemperature', 'DHWTemperature'])
    for (const change of changes) {
      const answer = frames.find((frame) => frame.topic === APP_STATUS && frame.t > change.t)
      expect(answer).toBeDefined()
      expect(answer!.t - change.t).toBeLessThan(FOREIGN_COMMAND_REFRESH_MS / 1000)
      const wanted = change.param![0]
      if (change.mode === 'power') {
        expect(answer!.status!.powerStatus).toBe(wanted)
      } else {
        expect(answer!.status!.DHWSettingTemp).toBe(wanted)
      }
    }
  })

  it('shows the app polling status every twenty seconds while it is open', () => {
    const polls = frames
      .filter((frame) => frame.topic === `${GATEWAY}status/channelstatus` && frame.clientID === APP)
      .map((frame) => frame.t)
    const gaps = polls.slice(1).map((t, index) => t - polls[index]!)
    expect(gaps.filter((gap) => Math.abs(gap - 20) < 1).length).toBeGreaterThanOrEqual(5)
  })

  it('shows no app-connection event from the app when it was opened', () => {
    expect(frames.some((frame) => frame.topic.startsWith('evt/'))).toBe(false)
  })
})

describe('the NPE-240A2 announce capture', () => {
  const frames = framesOf(announced)
  const listenerA = announced.listeners.find((listener) => listener.name === 'A')!

  it('announced status 1 at the start and status 0 at the end', () => {
    const events = frames.filter((frame) => frame.topic.startsWith('evt/'))
    expect(events.map((frame) => frame.connection?.status)).toEqual([1, 0])
    expect(events.every((frame) => frame.clientID === listenerA.clientID)).toBe(true)
  })

  it("sent nothing to the announcing client's own session topic", () => {
    expect(frames.some((frame) => frame.topic.includes(`/${listenerA.clientID}/`))).toBe(false)
  })
})
