/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * A second family, recorded rather than assumed: an NPE-240A2, family NPE2.
 * A tankless water heater that answers the same frames as the NCB combi and
 * fills the parts it does not have with placeholders, which is what several
 * decisions in the decoder exist to see through.
 *
 * Every recirculation setting the heater offers is pinned, all eight, because
 * which of them get the schedule switch was decided from these captures and
 * nothing else, including the conclusion that three of them cannot be told
 * apart.
 */

import { decodeChannel, parseChannelInfo, parseChannelStatus, type ChannelInfo } from '../../src/api/channel'
import externalAlways from '../fixtures/npe-240a2.channelinfo.external-always.json'
import externalHotButton from '../fixtures/npe-240a2.channelinfo.external-hotbutton.json'
import externalIntelligent from '../fixtures/npe-240a2.channelinfo.external-intelligent.json'
import externalWeekly from '../fixtures/npe-240a2.channelinfo.external-weekly.json'
import internalAlways from '../fixtures/npe-240a2.channelinfo.internal-always.json'
import internalIntelligent from '../fixtures/npe-240a2.channelinfo.internal-intelligent.json'
import internalWeekly from '../fixtures/npe-240a2.channelinfo.internal-weekly.json'
import none from '../fixtures/npe-240a2.channelinfo.none.json'
import scheduleOffStatusFrame from '../fixtures/npe-240a2.channelstatus.external-weekly-schedule-off.json'
import statusFrame from '../fixtures/npe-240a2.channelstatus.external-weekly.json'

const describedBy = (frame: unknown): ChannelInfo => parseChannelInfo(frame)[0]!

const info = describedBy(externalWeekly)
const status = parseChannelStatus(statusFrame)!
const observation = decodeChannel({ info, status })!

describe('a recorded NPE-240A2', () => {
  it('decodes as an NPE2 in Fahrenheit', () => {
    expect(observation.family).toBe('NPE2')
    expect(observation.scale).toBe('fahrenheit')
  })

  it('reads the hot water setpoint and the installer range', () => {
    expect(observation.dhwSetpoint).toBe(120)
    expect(observation.dhwMin).toBe(97)
    expect(observation.dhwMax).toBe(185)
  })

  it('gets no heating thermostat, though it reports heatControl on with 32-32 bounds', () => {
    // The placeholder case PROTOCOL.md describes, now on a real frame:
    // heatControl 1, setupHeatTempMin and Max both 32. Not a range.
    expect(info.raw.heatControl).toBe(1)
    expect(info.raw.setupHeatTempMin).toBe(32)
    expect(info.raw.setupHeatTempMax).toBe(32)
    expect(observation.heatingSupported).toBe(false)
  })

  it('reads the schedule toggle on in one capture and off in the other', () => {
    expect(observation.recirculationScheduleKnown).toBe(true)
    expect(observation.recirculationScheduleOn).toBe(true)

    const off = decodeChannel({ info, status: parseChannelStatus(scheduleOffStatusFrame)! })!
    expect(off.recirculationScheduleKnown).toBe(true)
    expect(off.recirculationScheduleOn).toBe(false)
  })

  it('is not treated as a HotButton installation while it runs its own pump', () => {
    // onDemandUse 3: the HotButton switch's check (onDemandUse 1) is false.
    expect(observation.recirculationEquipped).toBe(false)
    expect(observation.recirculationScheduleSupported).toBe(true)
  })
})

describe('the NPE-240A2 recirculation settings, as recorded', () => {
  const pump = { onDemandUse: 3, schedule: true, hotButton: false }
  const settings = [
    { setting: 'None', frame: none, onDemandUse: 2, panelDipSwitchInfo: 0, schedule: false, hotButton: false },
    { setting: 'Internal: Always', frame: internalAlways, ...pump, panelDipSwitchInfo: 1 },
    { setting: 'Internal: Intelligent', frame: internalIntelligent, ...pump, panelDipSwitchInfo: 1 },
    { setting: 'Internal: Weekly', frame: internalWeekly, ...pump, panelDipSwitchInfo: 1 },
    { setting: 'External: Always', frame: externalAlways, ...pump, panelDipSwitchInfo: 2 },
    { setting: 'External: Intelligent', frame: externalIntelligent, ...pump, panelDipSwitchInfo: 2 },
    { setting: 'External: Weekly', frame: externalWeekly, ...pump, panelDipSwitchInfo: 2 },
    { setting: 'External: HotButton', frame: externalHotButton, onDemandUse: 1, panelDipSwitchInfo: 0, schedule: false, hotButton: true },
  ]

  it.each(settings)(
    '$setting: onDemandUse $onDemandUse, panelDipSwitchInfo $panelDipSwitchInfo',
    (expected) => {
      const described = describedBy(expected.frame)
      expect(described.raw.onDemandUse).toBe(expected.onDemandUse)
      expect(described.raw.panelDipSwitchInfo).toBe(expected.panelDipSwitchInfo)

      const decoded = decodeChannel({ info: described, status })!
      expect(decoded.recirculationScheduleSupported).toBe(expected.schedule)
      expect(decoded.recirculationEquipped).toBe(expected.hotButton)
    },
  )

  it.each([
    ['Internal', internalWeekly, internalAlways, internalIntelligent],
    ['External', externalWeekly, externalAlways, externalIntelligent],
  ])('cannot tell %s Always or Intelligent from Weekly, which is why the switch cannot either', (_family, weekly, always, intelligent) => {
    // `DHWUse` is set aside: it read 1 in the Internal Always capture alone,
    // taken while that heater's status showed water flowing (operationMode 32,
    // a flow rate of 17). A reading of the moment, not the setting; every
    // other Always and Intelligent capture reads 2, the same as Weekly.
    const settingFields = (frame: unknown): Record<string, unknown> => {
      const { DHWUse: _live, ...rest } = describedBy(frame).raw
      return rest
    }
    expect(settingFields(always)).toEqual(settingFields(weekly))
    expect(settingFields(intelligent)).toEqual(settingFields(weekly))
  })

  it('reads DHWUse as a live value, set only in the capture taken mid-flow', () => {
    const dhwUse = settings.map(({ setting, frame }) => [setting, describedBy(frame).raw.DHWUse])
    expect(dhwUse.filter(([, value]) => value !== 2)).toEqual([['Internal: Always', 1]])
  })

  it('reports weeklyControl in every setting, which is why it cannot decide on its own', () => {
    for (const { frame } of settings) {
      expect(decodeChannel({ info: describedBy(frame), status })!.recirculationScheduleKnown).toBe(true)
    }
  })
})
