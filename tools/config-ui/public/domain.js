/* ==================== Domain ==================== */
function showStatusRows(id, rows) {
  const body = document.getElementById(id);
  body.replaceChildren(
    ...rows.map(function (row) {
      const line = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = row[0];
      const value = document.createElement('td');
      value.textContent = row[1];
      line.append(name, value);
      return line;
    }),
  );
}

function formatTime(value) {
  return value ? new Date(value).toLocaleString() : 'Not yet';
}

function describeHost(host) {
  if (host.status === 'created') return host.https ? 'Created, with HTTPS' : 'Created, without HTTPS';
  if (host.status === 'changed') {
    return 'Changed in Nginx Proxy Manager, ' + (host.https ? 'with HTTPS' : 'without HTTPS');
  }
  if (host.status === 'deleted') return 'Deleted in Nginx Proxy Manager';
  if (host.status === 'existing') return 'Was already set up';
  return 'Not created yet';
}

function describeCertificate(certificate) {
  if (certificate.status === 'issued') return 'Valid until ' + formatTime(certificate.expiresOn);
  if (certificate.status === 'manual') return 'Add one by hand in Nginx Proxy Manager';
  if (certificate.status === 'deleted') return 'Deleted in Nginx Proxy Manager';
  if (certificate.status === 'failed') {
    return certificate.error.replace(/[.\s]*$/, '. ') + 'Next attempt: ' + formatTime(certificate.nextAttempt);
  }
  return certificate.status === 'requesting' ? 'Being requested' : 'Not requested yet';
}

function showProxyStatus(status) {
  if (!status.enabled) {
    showStatusRows('proxy-status', [['Status', 'Off (ATTRACCESS_BASE_DOMAIN is not set)']]);
    return;
  }
  const hosts = status.hosts.map(function (host) {
    return [host.domain, describeHost(host)];
  });
  showStatusRows(
    'proxy-status',
    hosts.concat([
      ['Certificate', describeCertificate(status.certificate)],
      ['Last successful check', formatTime(status.lastSuccess)],
      ['Last error', status.lastError || 'None'],
    ]),
  );
}

function showHetznerStatus(status) {
  if (!status.enabled) {
    showStatusRows('hetzner-status', [['Status', 'Off (HETZNER_DNS_UPDATER_ENABLED is not set)']]);
    return;
  }
  showStatusRows('hetzner-status', [
    ['Zone', status.zone || 'Not found yet'],
    ['Names', status.names.join(', ') || 'Not known yet'],
    ['Address', status.ip || 'Not known yet'],
    ['Last successful update', formatTime(status.lastSuccess)],
    ['Last error', status.lastError || 'None'],
  ]);
}

function loadDomainStatus() {
  [
    ['proxy', showProxyStatus],
    ['hetzner', showHetznerStatus],
  ].forEach(function (entry) {
    request('GET', '/api/modules/' + entry[0] + '/status')
      .then(entry[1])
      .catch(function () {
        showStatusRows(entry[0] + '-status', [['Status', 'Connection error']]);
      });
  });
}

loadDomainStatus();
setInterval(loadDomainStatus, 10000);
