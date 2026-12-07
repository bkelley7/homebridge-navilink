# Fixtures

Recorded responses from real installations, with every identifying value replaced. The parser is tested against what the cloud actually sends, not against what the shapes in `docs/PROTOCOL.md` imply.

## What is here

| File | Recorded from |
| --- | --- |
| `ncb-240e.channelinfo.json` | An NCB-240E (NG) combi, gateway firmware 4352, on a single-appliance account |
| `ncb-240e.channelstatus.json` | The same appliance, idle: hot water enabled, space heating enabled, nothing firing |
| `nhw700-199ae.channelinfo.json` | An NHW700-199AE tankless water heater (family NPN, `unitType: 9`), gateway firmware 4352. From a user's redacted bug report |
| `nhw700-199ae.channelstatus.json` | The same appliance, idle, with hot water at 113 °F out and 92 °F in |
| `npe-240a2.channelinfo.<setting>.json` | An NPE-240A2 tankless water heater (family NPE2, `unitType: 11`, gateway `deviceType: 2`) with a recirculation pump, one capture per recirculation setting on the heater: `none`, `internal-always`, `internal-intelligent`, `internal-weekly`, `external-always`, `external-intelligent`, `external-weekly`, `external-hotbutton` |
| `npe-240a2.channelstatus.external-weekly.json` | The same appliance set to External with Weekly, idle, with the NaviLink app's schedule toggle on (`weeklyControl: 1`) |
| `npe-240a2.channelstatus.external-weekly-schedule-off.json` | The same setting with the app's schedule toggle off (`weeklyControl: 2`), recorded a few minutes after the file above, in the same session |
| `npe-240a2.app-change.json` | Not frames but a log of them: what four listeners on an NPE-240A2's gateway received while the NaviLink app was opened and used to change power, setpoint and the schedule toggle. Topics, `clientID`, command, mode, and the few status fields that show the change; times are seconds from the start |
| `npe-240a2.app-change-announce.json` | The same, for a setpoint change made after the first listener announced `app-connection` status 1 |
| `npe-240a2.weeklyschedule.json` | The `res/weeklyschedule` answer to a `0x01000006` read, from an NPE-240A2 tankless heater (family NPE2, `unitType: 11`, gateway `deviceType: 2`) with scheduled recirculation enabled (`weeklyControl: 1`). The shape is as recorded (seven days listed 1 to 7, two slots on days 1 and 7 and six on the others, alternating on and off, with `totalDayCount`), recorded from a test week in which every day was different, so a day written back to the wrong day shows. The **times** have been invented, and none matches a recorded one, because a recirculation schedule is a fair map of when a household is at home |
| `npe-240a2.weeklyschedule-control.app.json` | The NaviLink app's own `0x02000006` write, turning the schedule toggle off, recorded in the same session as the file above and carrying the same week, with the same invented times. Keys are in the order the app sent them, which is not stable from one write to the next. The app's `clientID` is replaced with `navilink-app-client` |

The NCB-240E is worth describing, because several of its readings are only meaningful in context. It has **no recirculation pump** (`onDemandUse` and `recirculationUse` both read `2`) and **no outdoor sensor** (`outdoorTemperature` reads `0`), which is what makes it the right fixture for testing that absent hardware is detected rather than reported as zero. It reports in **Fahrenheit** (`temperatureType: 2`), which is the harder of the two scales to convert for HomeKit.

The NHW700-199AE is the counterpart: a water heater with **no heating loop**, which still fills every heating field. Its heating flow and return read `32`, not `0`, and it reports `heatControl: 1`. It has the **recirculation button** (`onDemandUse: 1`) that the NCB-240E lacks. The redacted report kept only the last four digits of the MAC, and `additionalValue`, whose meaning is unknown, is left empty as in the NCB-240E fixtures.

The NPE-240A2 is a water heater with a recirculation pump, and the only fixture here recorded in every recirculation setting the heater offers. Its `onDemandUse` is not a plain flag: `2` for no recirculation, `1` for a HotButton (matching the NHW700-199AE), `3` for a pump the heater runs itself. Internal and External are where the water recirculates (through the heater only, or through a loop around the house), not where the pump is: all of these captures use the heater's built-in pump. In the pump modes, `panelDipSwitchInfo` tells internal (`1`) from external (`2`), and answering yes to the heater's question about a separate external pump connected to its PCB adds `4` (External Weekly reads `6`; that is the only field that changes, in `npe-240a2.channelinfo.external-weekly-pcb-pump.json`). It reads `0` for None and for External HotButton, and the NHW700-199AE reports `4`. Within Internal, and within External, the Always, Intelligent and Weekly captures are identical in every field except one: `DHWUse` reads `1` in the Internal Always capture alone, which was taken while water was flowing (its status showed `operationMode: 32` and a flow rate of 17). That is likely a reading of the moment, not the setting: no idle Internal Always capture has been taken to confirm it. Like the NHW700-199AE, it reports `heatControl: 1` with `setupHeatTempMin` and `setupHeatTempMax` both `32`, a placeholder rather than a range.

## The values that were replaced

Every fixture uses the same substitutions, which are the ones the documentation uses too:

| Real value | In a fixture |
| --- | --- |
| Gateway MAC | `a1b2c3d4e5f6` |
| Account sequence number | `100000` |
| Home sequence number | `200000` |
| Device name | `Zone One` |
| Email address | `someone@example.com` |
| `sessionID` | A synthetic value from `1700000000`, in the same shape as recorded |
| Another client's `clientID` (a UUID) | `navilink-app-client`, or `listener-a` to `listener-d` for the recording's own listeners: not hex, so no part of one can pass for a MAC |

`sessionID` is the request time the gateway echoes back, so a real one says when the capture was taken, to the second. Keep its shape when replacing it: the gateway truncates it from milliseconds to seconds (see `docs/PROTOCOL.md`), which is why the NPE-240A2 files carry ten digits. `pseudonymise.js` does not rewrite it, because it is not a fixed value a map can name; replace it by hand.

**A raw capture must never be committed.** It carries the gateway MAC, which is the appliance's address in every MQTT topic, so it is a capability as well as an identifier. From `device/info` it also carries the installation's street address and coordinates. `scripts/capture-fixture.js` writes to `tests/fixtures/raw/`, which is git-ignored, and `scripts/pseudonymise.js` rewrites a capture and then proves that no mapped value survived.

`clientID` embeds the gateway MAC in a different form from `response.macAddress`. The pseudonymiser checks its own output instead of trusting the list of fields it was told about, and `tests/unit/fixtures.test.ts` fails the build if a MAC that is not the documented example appears anywhere in this directory.
