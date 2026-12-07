/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * A recorded NPE-240A2, family NPE2. A tankless water heater that answers the
 * same frames as the NCB combi and fills the parts it does not have with
 * placeholders, which is what several decisions in the decoder exist to see
 * through.
 *
 * All eight recirculation settings the heater offers are pinned, from a heater
 * that has a recirculation pump, because `onDemandUse` turns out not to be a
 * plain flag on this family.
 */

import { decodeChannel, parseChannelInfo, parseChannelStatus, type ChannelInfo } from '../../src/api/channel'
import externalAlways from '../fixtures/npe-240a2.channelinfo.external-always.json'
import externalHotButton from '../fixtures/npe-240a2.channelinfo.external-hotbutton.json'
import externalIntelligent from '../fixtures/npe-240a2.channelinfo.external-intelligent.json'
import externalWeekly from '../fixtures/npe-240a2.channelinfo.external-weekly.json'
import externalWeeklyPcbPump from '../fixtures/npe-240a2.channelinfo.external-weekly-pcb-pump.json'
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

  it('reports the NaviLink app\'s schedule toggle as weeklyControl: 1 on, 2 off', () => {
    // Recorded minutes apart in one session by flipping the app's
    // scheduled-recirculation toggle. Apart from weeklyControl, the two status
    // frames differ only in live readings: RSSI and the inlet and outlet
    // temperatures.
    expect(status.raw.weeklyControl).toBe(1)
    expect(parseChannelStatus(scheduleOffStatusFrame)!.raw.weeklyControl).toBe(2)
  })
})

describe('the NPE-240A2 recirculation settings, as recorded', () => {
  // `hotButton` is what the recirculation switch's pump check, onDemandUse 1,
  // makes of each setting.
  const settings = [
    { setting: 'None', frame: none, onDemandUse: 2, panelDipSwitchInfo: 0, hotButton: false },
    { setting: 'Internal: Always', frame: internalAlways, onDemandUse: 3, panelDipSwitchInfo: 1, hotButton: false },
    { setting: 'Internal: Intelligent', frame: internalIntelligent, onDemandUse: 3, panelDipSwitchInfo: 1, hotButton: false },
    { setting: 'Internal: Weekly', frame: internalWeekly, onDemandUse: 3, panelDipSwitchInfo: 1, hotButton: false },
    { setting: 'External: Always', frame: externalAlways, onDemandUse: 3, panelDipSwitchInfo: 2, hotButton: false },
    { setting: 'External: Intelligent', frame: externalIntelligent, onDemandUse: 3, panelDipSwitchInfo: 2, hotButton: false },
    { setting: 'External: Weekly', frame: externalWeekly, onDemandUse: 3, panelDipSwitchInfo: 2, hotButton: false },
    { setting: 'External: Weekly, pump wired to the PCB', frame: externalWeeklyPcbPump, onDemandUse: 3, panelDipSwitchInfo: 6, hotButton: false },
    { setting: 'External: HotButton', frame: externalHotButton, onDemandUse: 1, panelDipSwitchInfo: 0, hotButton: true },
  ]

  it.each(settings)(
    '$setting: onDemandUse $onDemandUse, panelDipSwitchInfo $panelDipSwitchInfo',
    (expected) => {
      const described = describedBy(expected.frame)
      expect(described.raw.onDemandUse).toBe(expected.onDemandUse)
      expect(described.raw.panelDipSwitchInfo).toBe(expected.panelDipSwitchInfo)
      expect(decodeChannel({ info: described, status })!.recirculationEquipped).toBe(expected.hotButton)
    },
  )

  it.each([
    ['Internal', internalWeekly, internalAlways, internalIntelligent],
    ['External', externalWeekly, externalAlways, externalIntelligent],
  ])('cannot tell %s Always or Intelligent from Weekly', (_family, weekly, always, intelligent) => {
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

  it('tells a separate pump wired to the PCB only by panelDipSwitchInfo, and still offers the schedule switch', () => {
    // Answering yes to the heater's question about a separate external pump
    // connected to the PCB added 4 to panelDipSwitchInfo (2 to 6) and changed
    // nothing else. onDemandUse, which the switches go by, stayed 3.
    const { panelDipSwitchInfo: withPump, ...pumpRest } = describedBy(externalWeeklyPcbPump).raw
    const { panelDipSwitchInfo: without, ...rest } = describedBy(externalWeekly).raw
    expect([without, withPump]).toEqual([2, 6])
    expect(pumpRest).toEqual(rest)
    expect(
      decodeChannel({ info: describedBy(externalWeeklyPcbPump), status })!.recirculationScheduleSupported,
    ).toBe(true)
  })

  it('reads DHWUse as a live value, set only in the capture taken mid-flow', () => {
    const dhwUse = settings.map(({ setting, frame }) => [setting, describedBy(frame).raw.DHWUse])
    expect(dhwUse.filter(([, value]) => value !== 2)).toEqual([['Internal: Always', 1]])
  })
})
