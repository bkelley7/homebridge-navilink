/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * These frames are sent to a gas appliance, so they are asserted field by
 * field against the shapes the gateway accepts, not checked for plausibility.
 */

import {
  appDisconnectWill,
  channelInfoRequest,
  channelStatusRequest,
  Command,
  ControlMode,
  dhwSetpointControl,
  heatingEnableControl,
  heatingSetpointControl,
  onDemandControl,
  OnOff,
  powerControl,
  PROTOCOL_VERSION,
  weeklyScheduleControl,
  weeklyScheduleRequest,
  type RequestContext,
} from '../../src/api/protocol'
import { parseWeeklySchedule, type ScheduleDay } from '../../src/api/schedule'
import { buildTopics, responseTopic } from '../../src/api/topics'
import scheduleFrame from '../fixtures/npe-240a2.weeklyschedule.json'
import appScheduleWrite from '../fixtures/npe-240a2.weeklyschedule-control.app.json'

const context: RequestContext = {
  macAddress: 'a1b2c3d4e5f6',
  deviceType: 1,
  homeSeq: '200000',
  userSeq: '100000',
  clientId: 'client-1',
  additionalValue: 'SERIAL-0001',
}
const topics = buildTopics(context)
const control = {
  context,
  topics,
  responseTopic: responseTopic(context, 'channelstatus'),
  channelNumber: 1,
}

function parse(payload: string) {
  return JSON.parse(payload) as {
    clientID: string
    protocolVersion: number
    sessionID: string
    requestTopic: string
    responseTopic: string
    request: {
      command: number
      deviceType: number
      macAddress: string
      additionalValue: string
      control?: { channelNumber: number; mode: string; param: number[] }
      status?: { channelNumber: number; unitNumberStart: number; unitNumberEnd: number }
    }
  }
}

describe('command codes', () => {
  it('splits reads and writes by the high byte', () => {
    expect(Command.CHANNEL_INFO).toBe(16_777_217)
    expect(Command.CHANNEL_STATUS).toBe(16_777_220)
    expect(Command.POWER).toBe(33_554_433)
    expect(Command.HEAT).toBe(33_554_434)
    expect(Command.DHW_TEMPERATURE).toBe(33_554_435)
    expect(Command.HEAT_TEMPERATURE).toBe(33_554_436)
    expect(Command.ON_DEMAND).toBe(33_554_437)
  })

  it('uses 1 and 2 for on and off, not 1 and 0', () => {
    // Zero means "unknown" throughout this protocol, so a command carrying
    // it asks for nothing at all.
    expect(OnOff.ON).toBe(1)
    expect(OnOff.OFF).toBe(2)
  })
})

describe('the request envelope', () => {
  const frame = parse(channelInfoRequest({
    context,
    topics,
    responseTopic: responseTopic(context, 'channelinfo'),
  }).payload)

  it('carries the client, version and both topics', () => {
    expect(frame.clientID).toBe('client-1')
    expect(frame.protocolVersion).toBe(PROTOCOL_VERSION)
    expect(frame.requestTopic).toBe('cmd/1/navilink-a1b2c3d4e5f6/status/start')
    expect(frame.responseTopic).toBe('cmd/1/200000/100000/client-1/res/channelinfo')
  })

  it('addresses the gateway in every request', () => {
    expect(frame.request.macAddress).toBe('a1b2c3d4e5f6')
    expect(frame.request.deviceType).toBe(1)
    expect(frame.request.additionalValue).toBe('SERIAL-0001')
  })

  it('sends a sessionID the cloud will mangle but nothing depends on', () => {
    // The cloud echoes it truncated from milliseconds to seconds, so
    // correlating on it silently never matches. Responses are matched by
    // topic instead; this only has to be present and plausible.
    expect(frame.sessionID).toMatch(/^\d{13}$/)
  })
})

describe('channelStatusRequest', () => {
  it('asks for an inclusive, one-based unit range', () => {
    const frame = parse(channelStatusRequest({
      ...control,
      unitCount: 3,
    }).payload)

    expect(frame.request.command).toBe(Command.CHANNEL_STATUS)
    expect(frame.request.status).toEqual({
      channelNumber: 1,
      unitNumberStart: 1,
      unitNumberEnd: 3,
    })
  })

  it('never asks for fewer than one unit', () => {
    const frame = parse(channelStatusRequest({ ...control, unitCount: 0 }).payload)

    expect(frame.request.status?.unitNumberEnd).toBe(1)
  })
})

describe('control frames', () => {
  it('all go to the one control topic', () => {
    // There is no per-function control topic.
    for (const frame of [
      powerControl({ ...control, on: true }),
      heatingEnableControl({ ...control, on: true }),
      dhwSetpointControl({ ...control, native: 120, scale: 'fahrenheit' }),
      onDemandControl({ ...control, on: true }),
    ]) {
      expect(frame.topic).toBe('cmd/1/navilink-a1b2c3d4e5f6/control')
    }
  })

  it('answer to the channel-status response topic', () => {
    // A control is answered with a status frame, not an acknowledgement.
    const frame = parse(powerControl({ ...control, on: true }).payload)

    expect(frame.responseTopic).toBe('cmd/1/200000/100000/client-1/res/channelstatus')
  })

  it('builds a power command', () => {
    expect(parse(powerControl({ ...control, on: true }).payload).request).toMatchObject({
      command: 33_554_433,
      control: { channelNumber: 1, mode: 'power', param: [1] },
    })
    expect(parse(powerControl({ ...control, on: false }).payload).request.control?.param)
      .toEqual([2])
  })

  it('builds a space-heating enable command', () => {
    expect(parse(heatingEnableControl({ ...control, on: true }).payload).request).toMatchObject({
      command: 33_554_434,
      control: { channelNumber: 1, mode: 'heat', param: [1] },
    })
  })

  it('builds a hot water setpoint command', () => {
    expect(parse(dhwSetpointControl({
      ...control,
      native: 120,
      scale: 'fahrenheit',
    }).payload).request).toMatchObject({
      command: 33_554_435,
      control: { channelNumber: 1, mode: 'DHWTemperature', param: [120] },
    })
  })

  it('builds a space-heating setpoint command on its own code', () => {
    // Own command code and own mode string, not the DHW pair.
    const frame = parse(heatingSetpointControl({
      ...control,
      native: 110,
      scale: 'fahrenheit',
    }).payload)

    expect(frame.request.command).toBe(33_554_436)
    expect(frame.request.command).not.toBe(Command.DHW_TEMPERATURE)
    expect(frame.request.control?.mode).toBe('heatTemperature')
  })

  it('builds a recirculation command', () => {
    expect(parse(onDemandControl({ ...control, on: true }).payload).request).toMatchObject({
      command: 33_554_437,
      control: { mode: 'onDemand', param: [1] },
    })
  })

  it('encodes a Celsius setpoint in half-degree ticks', () => {
    // The same encoding as the read side. If the two ever disagree, a
    // setpoint written as 120 reads back as 60 and the thermostat appears to
    // halve itself on every write.
    const frame = parse(dhwSetpointControl({
      ...control,
      native: 47.5,
      scale: 'celsius',
    }).payload)

    expect(frame.request.control?.param).toEqual([95])
  })

  it('always sends param as an array', () => {
    // The gateway parses it as a list; a bare number is rejected.
    const frame = parse(powerControl({ ...control, on: true }).payload)

    expect(Array.isArray(frame.request.control?.param)).toBe(true)
  })

  it('keeps the mode strings exactly as the vendor app spells them', () => {
    // The capitalisation is not consistent between them, and the gateway
    // dispatches on the string.
    expect(ControlMode.POWER).toBe('power')
    expect(ControlMode.DHW_TEMPERATURE).toBe('DHWTemperature')
    expect(ControlMode.HEAT).toBe('heat')
    expect(ControlMode.HEAT_TEMPERATURE).toBe('heatTemperature')
    expect(ControlMode.ON_DEMAND).toBe('onDemand')
  })
})

describe('appDisconnectWill', () => {
  it('announces a disconnect on the app-connection topic', () => {
    const will = JSON.parse(appDisconnectWill(context, topics.appConnection)) as {
      event: { connection: { os: string; status: number } }
      sessionID: string
    }

    expect(will.event.connection).toEqual({ os: 'A', status: 0 })
    expect(will.sessionID).toBe('')
  })
})

describe('the weekly schedule', () => {
  const parsed = parseWeeklySchedule(scheduleFrame)
  if (!parsed.ok) {
    throw new Error(`fixture should parse: ${parsed.problems.join('; ')}`)
  }
  const days: readonly ScheduleDay[] = parsed.schedule.days
  const scheduleInput = {
    context,
    topics,
    responseTopic: responseTopic(context, 'weeklyschedule'),
    channelNumber: 1,
  }

  type ScheduleWrite = {
    responseTopic: string
    requestTopic: string
    request: Record<string, unknown> & {
      control: { channelNumber: number; weeklyControl: number; weeklyScheduleList: ScheduleDay[] }
    }
  }

  it('is read with 0x01000006 on its own status topic, as the app does', () => {
    const frame = weeklyScheduleRequest(scheduleInput)
    const body = parse(frame.payload)
    expect(frame.topic).toBe('cmd/1/navilink-a1b2c3d4e5f6/status/weeklyschedule')
    expect(body.requestTopic).toBe(frame.topic)
    expect(body.responseTopic).toBe('cmd/1/200000/100000/client-1/res/weeklyschedule')
    expect(body.request).toEqual({
      additionalValue: context.additionalValue,
      command: 16_777_222,
      deviceType: 1,
      macAddress: 'a1b2c3d4e5f6',
      status: { channelNumber: 1 },
    })
  })

  it('is written with 0x02000006 on control/weeklyschedule, with no mode or param', () => {
    const frame = weeklyScheduleControl({ ...scheduleInput, on: false, days })
    const body = JSON.parse(frame.payload) as ScheduleWrite
    expect(frame.topic).toBe('cmd/1/navilink-a1b2c3d4e5f6/control/weeklyschedule')
    expect(body.requestTopic).toBe(frame.topic)
    expect(body.request.command).toBe(33_554_438)
    expect(Object.keys(body.request.control).sort())
      .toEqual(['channelNumber', 'weeklyControl', 'weeklyScheduleList'])
  })

  it('encodes on as 1 and off as 2, like every other flag', () => {
    const on = JSON.parse(weeklyScheduleControl({ ...scheduleInput, on: true, days }).payload) as ScheduleWrite
    const off = JSON.parse(weeklyScheduleControl({ ...scheduleInput, on: false, days }).payload) as ScheduleWrite
    expect(on.request.control.weeklyControl).toBe(1)
    expect(off.request.control.weeklyControl).toBe(2)
  })

  it('carries the schedule it was given, unchanged, in both directions', () => {
    for (const on of [true, false]) {
      const body = JSON.parse(weeklyScheduleControl({ ...scheduleInput, on, days }).payload) as ScheduleWrite
      expect(body.request.control.weeklyScheduleList).toEqual(days)
      // And it reads back as the same week, so the write is a round trip.
      const reread = parseWeeklySchedule(body)
      if (!reread.ok) {throw new Error(reread.problems.join('; '))}
      expect(reread.schedule.days).toEqual(days)
    }
  })

  it("matches the NaviLink app's own write, key for key and day for day", () => {
    // The app's write and the read answer were recorded in the same session,
    // carrying the same week; the fixtures carry the same invented times.
    // Only sessionID, a timestamp, can differ. Key order is not compared: the
    // app's own order changes from one write to the next.
    const appContext: RequestContext = {
      macAddress: 'a1b2c3d4e5f6',
      deviceType: 2,
      homeSeq: '200000',
      userSeq: '100000',
      clientId: 'navilink-app-client',
      additionalValue: '',
    }
    const frame = weeklyScheduleControl({
      context: appContext,
      topics: buildTopics(appContext),
      responseTopic: responseTopic(appContext, 'weeklyschedule'),
      channelNumber: 1,
      on: false,
      days,
    })
    const mine = JSON.parse(frame.payload) as Record<string, unknown>
    const { sessionID: mySession, ...myRest } = mine
    const { sessionID: appSession, ...appRest } = appScheduleWrite as Record<string, unknown>
    expect(frame.topic).toBe(appScheduleWrite.requestTopic)
    expect(myRest).toEqual(appRest)
    expect(typeof mySession).toBe(typeof appSession)
    expect(String(mySession)).toMatch(/^[0-9]{13}$/)
    expect(appScheduleWrite.request.control.weeklyScheduleList.map((day) => day.day)).toEqual([7, 6, 5, 4, 3, 2, 1])
  })

  it('copies the schedule, so a caller editing its array afterwards changes nothing sent', () => {
    const mine = structuredClone(days) as ScheduleDay[]
    const frame = weeklyScheduleControl({ ...scheduleInput, on: true, days: mine })
    mine[0]!.schdList[0]!.hh = 3
    const body = JSON.parse(frame.payload) as ScheduleWrite
    expect(body.request.control.weeklyScheduleList).toEqual(days)
  })
})
