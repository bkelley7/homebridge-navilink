/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview The recirculation schedule switch.
 *
 * Mirrors the NaviLink app's scheduled-recirculation toggle, with the same
 * sense. **On**: the pump follows the weekly schedule set in the app. **Off**:
 * it recirculates all the time. The schedule itself is never edited here. A
 * HomeKit user who wants "always hot" overnight, or for guests, flips one
 * tile instead of opening the app.
 *
 * ## Only on a heater whose recirculation can follow a schedule
 *
 * `weeklyControl` is reported in every recirculation setting, including None
 * and HotButton, so it cannot decide this on its own. `onDemandUse: 3` means
 * the heater runs an internal or external pump itself, which is the only
 * setting with a schedule to follow; see `ON_DEMAND_USE_PUMP` in
 * `api/channel.ts`. Anywhere else the switch says so once and reports No
 * Response, and a press sends nothing.
 *
 * The heater's Always, Intelligent and Weekly settings look identical in
 * every frame the cloud sends, so this cannot tell them apart. The toggle
 * means something only in Weekly, which the settings page says.
 *
 * ## A press is a read and a write
 *
 * The protocol cannot set the flag alone, so the session reads the schedule
 * and sends it back unchanged with the new flag (see `api/schedule.ts`). If
 * the schedule cannot be read exactly, nothing is sent and the tile springs
 * back. The log says why.
 */

import type { CharacteristicValue, Service } from 'homebridge'

import type { ChannelObservation, RefreshReason } from '../types'
import { ControlRejectedError, describeError, forLog } from '../utils'
import { BaseAccessory } from './base-accessory'
import type { AccessoryInit } from './host'

/** Scheduled recirculation on or off, as a HomeKit switch. */
export class RecirculationScheduleAccessory extends BaseAccessory {
  private readonly service: Service

  /** The last reason already logged for being unusable, so each is said once. */
  private warnedReason: string | undefined

  constructor(init: AccessoryInit) {
    super(init)
    const { Characteristic, Service: HapService } = this.host.hap
    this.service = this.requireService(HapService.Switch)
    this.service.setCharacteristic(Characteristic.Name, this.displayName)
    this.service
      .getCharacteristic(Characteristic.On)
      .onGet(() => this.readOn())
      .onSet(async (value) => this.writeOn(value))
  }

  private readOn(): CharacteristicValue {
    const observation = this.requireObservedState()
    if (unusableReason(observation) !== undefined) {
      throw this.communicationFailure()
    }
    return observation.recirculationScheduleOn
  }

  private async writeOn(value: CharacteristicValue): Promise<void> {
    const wantOn = value === true
    const observation = this.host.observationFor(this.deviceId)
    if (observation === undefined) {
      this.host.log.debug(`${forLog(this.displayName)}: schedule state unknown`)
      throw this.communicationFailure()
    }
    if (this.declineIfReadOnly()) {
      this.restore()
      return
    }
    const reason = unusableReason(observation)
    if (reason !== undefined) {
      this.warnUnusable(reason)
      throw this.communicationFailure()
    }
    if (observation.recirculationScheduleOn === wantOn) {
      // Not just tidiness: every press rewrites the whole week, so a press
      // that changes nothing is a write worth not making.
      this.host.log.debug(
        `${forLog(this.displayName)}: already ${wantOn ? 'on schedule' : 'always on'}; nothing sent`,
      )
      return
    }
    await this.completeWithinBudget('recirculation schedule', async () => {
      try {
        await this.host.control(this.deviceId).setRecirculationSchedule(wantOn)
        this.host.noteOptimisticWrite(this.deviceId, { recirculationScheduleOn: wantOn })
        this.logAction(wantOn ? 'RECIRCULATE ON SCHEDULE' : 'RECIRCULATE ALWAYS')
      } catch (error) {
        const reason = error instanceof ControlRejectedError ? error.message : describeError(error)
        this.host.log.warn(`${forLog(this.displayName)}: schedule change failed: ${reason}`)
        this.restore()
      }
    })
  }

  protected override updateFromObservation(
    observation: ChannelObservation,
    _reason: RefreshReason,
  ): void {
    const reason = unusableReason(observation)
    if (reason !== undefined) {
      this.warnUnusable(reason)
      this.markUnavailable()
      return
    }
    // Usable again (the heater's setting changed back): a later change away
    // deserves its own line.
    this.warnedReason = undefined
    this.publish(this.service, this.host.hap.Characteristic.On, observation.recirculationScheduleOn)
  }

  private restore(): void {
    const observation = this.host.observationFor(this.deviceId)
    if (observation === undefined || unusableReason(observation) !== undefined) {
      return
    }
    this.service.updateCharacteristic(
      this.host.hap.Characteristic.On,
      observation.recirculationScheduleOn,
    )
  }

  private warnUnusable(reason: string): void {
    if (this.warnedReason === reason) {
      return
    }
    this.warnedReason = reason
    this.host.log.warn(`${forLog(this.displayName)}: ${reason}`)
  }
}

/** Why the switch cannot be used with this observation, or undefined if it can. */
function unusableReason(observation: ChannelObservation): string | undefined {
  if (!observation.recirculationScheduleSupported) {
    return 'recirculation is not in a scheduled pump mode (set to None or HotButton on the heater)'
  }
  if (!observation.recirculationScheduleKnown) {
    return 'no recirculation schedule reported'
  }
  return undefined
}
