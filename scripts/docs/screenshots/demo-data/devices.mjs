// Extra demo data for shots/devices.mjs: a RabbitMQ broker as second MQTT server, for the RabbitMQ page.
// Only when one runs here with the user guest/guest, else it is skipped:
//   docker run -d --name docs-rabbitmq -p 127.0.0.1:1893:1883 -p 127.0.0.1:15692:15672 rabbitmq:4-management
//   docker exec docs-rabbitmq rabbitmq-plugins enable rabbitmq_mqtt
const MQTT_PORT = 1893;
const MANAGEMENT_PORT = 15692;

export default async function addDeviceData({ call, mqttServers }) {
  const isRunning = await fetch(`http://127.0.0.1:${MANAGEMENT_PORT}`).then(
    ({ ok }) => ok,
    () => false,
  );
  if (!isRunning || mqttServers.RabbitMQ) return;
  const server = await call.admin('POST', '/mqtt/servers', {
    name: 'RabbitMQ',
    host: '127.0.0.1',
    port: MQTT_PORT,
    username: 'guest',
    password: 'guest',
    // Two clients with the same ID on one broker throw each other out.
    clientId: 'attraccess-manual-rabbitmq',
    useTls: false,
  });
  await call.admin('PUT', `/rabbitmq/settings/${server.id}`, { managementPort: MANAGEMENT_PORT }, { optional: true });
}
