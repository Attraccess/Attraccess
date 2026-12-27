import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('boots without Nest warning about missing decorator metadata', () => {
  expect(plugin.warnings).toEqual([]);
});

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'IcalFeedsController.create': 'CreateIcalFeedBody',
    'IcalFeedsController.update': 'UpdateIcalFeedBody',
    'ReservationChangesController.approve': 'ChangeDecisionBody',
    'ReservationChangesController.change': 'ChangeReservationBody',
    'ReservationChangesController.reject': 'ChangeDecisionBody',
    'ReservationChangesController.withdraw': 'WithdrawChangeBody',
    'ReservationSettingsController.updateSettings': 'UpdateResourceSettingsBody',
    'ReservationsController.approve': 'SeenReasonBody',
    'ReservationsController.cancel': 'SeenReasonBody',
    'ReservationsController.create': 'CreateReservationBody',
    'ReservationsController.endEarly': 'SeenBody',
    'ReservationsController.reject': 'SeenReasonBody',
  });
});

// "false" must not be read as true, and null must not count as an answer to what happens with future bookings.
it.each(['false', null, 0])('refuses cancelFutureBookings: %j', async (cancelFutureBookings) => {
  const response = await request(plugin.app.getHttpServer())
    .put('/reservations/resources/1/settings')
    .send({ enabled: false, cancelFutureBookings })
    .expect(400);
  expect(response.body.message).toEqual(['cancelFutureBookings must be a boolean value']);
  expect(plugin.service).not.toHaveBeenCalled();
});
