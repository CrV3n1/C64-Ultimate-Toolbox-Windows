// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const os = require('node:os');
const net = require('node:net');
const dgram = require('node:dgram');
const { ApiClient } = require('./api');

/** IPv4 addresses of this PC, physical networks first. */
function localAddresses() {
  const virtual = /virtual|vethernet|wsl|docker|hyper-v|vmware|loopback|bluetooth/i;
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => list.map((a) => ({ name, ...a })))
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .sort((a, b) => virtual.test(a.name) - virtual.test(b.name));
}

/** The address of this PC that the device can reach: the one Windows would route to it from. */
function addressTowards(host) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const finish = (a) => { try { s.close(); } catch { /* closed */ } resolve(a); };
    s.on('error', () => finish(localAddresses()[0]?.address ?? null));
    s.connect(9, host, () => finish(s.address().address));
  });
}

function portOpen(host, port, timeout = 1500) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const end = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(timeout, () => end(false));
    s.on('connect', () => end(true));
    s.on('error', () => end(false));
  });
}

async function probe(ip) {
  if (!(await portOpen(ip, 80, 900))) return null;
  const client = new ApiClient(ip, null);
  try {
    const info = await client.info(2000);
    if (!info.product) return null;
    return { ip, product: String(info.product), hostname: String(info.hostname ?? ''), firmware: String(info.firmware_version ?? ''), locked: false, ftp: await portOpen(ip, 21) };
  } catch (e) {
    if (e.status === 403) { // password protected
      return { ip, product: 'Ultimate device', hostname: '', firmware: '', locked: true, ftp: await portOpen(ip, 21) };
    }
    return null;
  } finally { client.close(); }
}

/** Looks for Ultimate devices in the /24 around each address of this PC. */
async function scan(onFound) {
  const own = localAddresses();
  const subnets = [...new Set(own.map((a) => a.address.split('.').slice(0, 3).join('.')))].slice(0, 4);
  const mine = new Set(own.map((a) => a.address));
  const queue = subnets.flatMap((s) => Array.from({ length: 254 }, (_, i) => `${s}.${i + 1}`)).filter((ip) => !mine.has(ip));
  await Promise.all(Array.from({ length: 96 }, async () => {
    while (queue.length) { const d = await probe(queue.shift()); if (d) onFound(d); }
  }));
}

module.exports = { scan, localAddresses, addressTowards };
