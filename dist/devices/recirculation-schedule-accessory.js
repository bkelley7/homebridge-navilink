"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecirculationScheduleAccessory = void 0;
const utils_1 = require("../utils");
const base_accessory_1 = require("./base-accessory");
/** Scheduled recirculation on or off, as a HomeKit switch. */
class RecirculationScheduleAccessory extends base_accessory_1.BaseAccessory {
    service;
    /** The last reason already logged for being unusable, so each is said once. */
    warnedReason;
    constructor(init) {
        super(init);
        const { Characteristic, Service: HapService } = this.host.hap;
        this.service = this.requireService(HapService.Switch);
        this.service.setCharacteristic(Characteristic.Name, this.displayName);
        this.service
            .getCharacteristic(Characteristic.On)
            .onGet(() => this.readOn())
            .onSet(async (value) => this.writeOn(value));
    }
    readOn() {
        const observation = this.requireObservedState();
        if (unusableReason(observation) !== undefined) {
            throw this.communicationFailure();
        }
        return observation.recirculationScheduleOn;
    }
    async writeOn(value) {
        const wantOn = value === true;
        const observation = this.host.observationFor(this.deviceId);
        if (observation === undefined) {
            this.host.log.debug(`${(0, utils_1.forLog)(this.displayName)}: schedule state unknown`);
            throw this.communicationFailure();
        }
        if (this.declineIfReadOnly()) {
            this.restore();
            return;
        }
        const reason = unusableReason(observation);
        if (reason !== undefined) {
            this.warnUnusable(reason);
            throw this.communicationFailure();
        }
        if (observation.recirculationScheduleOn === wantOn) {
            // Not just tidiness: every press rewrites the whole week, so a press
            // that changes nothing is a write worth not making.
            this.host.log.debug(`${(0, utils_1.forLog)(this.displayName)}: already ${wantOn ? 'on schedule' : 'always on'}; nothing sent`);
            return;
        }
        await this.completeWithinBudget('recirculation schedule', async () => {
            try {
                await this.host.control(this.deviceId).setRecirculationSchedule(wantOn);
                this.host.noteOptimisticWrite(this.deviceId, { recirculationScheduleOn: wantOn });
                this.logAction(wantOn ? 'RECIRCULATE ON SCHEDULE' : 'RECIRCULATE ALWAYS');
            }
            catch (error) {
                const reason = error instanceof utils_1.ControlRejectedError ? error.message : (0, utils_1.describeError)(error);
                this.host.log.warn(`${(0, utils_1.forLog)(this.displayName)}: schedule change failed: ${reason}`);
                this.restore();
            }
        });
    }
    updateFromObservation(observation, _reason) {
        const reason = unusableReason(observation);
        if (reason !== undefined) {
            this.warnUnusable(reason);
            this.markUnavailable();
            return;
        }
        // Usable again (the heater's setting changed back): a later change away
        // deserves its own line.
        this.warnedReason = undefined;
        this.publish(this.service, this.host.hap.Characteristic.On, observation.recirculationScheduleOn);
    }
    restore() {
        const observation = this.host.observationFor(this.deviceId);
        if (observation === undefined || unusableReason(observation) !== undefined) {
            return;
        }
        this.service.updateCharacteristic(this.host.hap.Characteristic.On, observation.recirculationScheduleOn);
    }
    warnUnusable(reason) {
        if (this.warnedReason === reason) {
            return;
        }
        this.warnedReason = reason;
        this.host.log.warn(`${(0, utils_1.forLog)(this.displayName)}: ${reason}`);
    }
}
exports.RecirculationScheduleAccessory = RecirculationScheduleAccessory;
/** Why the switch cannot be used with this observation, or undefined if it can. */
function unusableReason(observation) {
    if (!observation.recirculationScheduleSupported) {
        return 'recirculation is not in a scheduled pump mode (set to None or HotButton on the heater)';
    }
    if (!observation.recirculationScheduleKnown) {
        return 'no recirculation schedule reported';
    }
    return undefined;
}
