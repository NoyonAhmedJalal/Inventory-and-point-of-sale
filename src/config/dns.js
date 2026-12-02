const dns = require('dns');
const net = require('net');
const fs = require('fs');
const { execFileSync } = require('child_process');

const PUBLIC_DNS = ['8.8.8.8', '1.1.1.1'];

const isLoopback = (server) => {
  if (!net.isIP(server)) return false;
  return server === '127.0.0.1' || server === '::1' || server.startsWith('127.');
};

// Node sometimes only sees 127.0.0.1 as its resolver (for example when the
// system resolver is provided by DHCP), which makes SRV lookups for
// mongodb+srv:// connections fail with querySrv ECONNREFUSED. Collect the
// real system resolvers so they can be used as a fallback.
const systemDnsServers = () => {
  const servers = [];

  try {
    if (process.platform === 'win32') {
      const output = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Get-DnsClientServerAddress -AddressFamily IPv4 | ' +
            'Where-Object { $_.ServerAddresses } | ' +
            'ForEach-Object { $_.ServerAddresses }',
        ],
        { encoding: 'utf8', timeout: 8000, windowsHide: true }
      );

      servers.push(...output.split(/\r?\n/));
    } else if (process.platform === 'linux' || process.platform === 'darwin') {
      const resolvConf = fs.readFileSync('/etc/resolv.conf', 'utf8');
      for (const line of resolvConf.split('\n')) {
        const match = line.match(/^\s*nameserver\s+(\S+)/i);
        if (match) servers.push(match[1]);
      }
    }
  } catch {
    // Ignore: public resolvers below are still tried.
  }

  return servers.map((server) => server.trim()).filter((server) => net.isIP(server) && !isLoopback(server));
};

const srvHostFromUri = (uri) => {
  const match = /^mongodb\+srv:\/\/(?:[^@/]+@)?([^/?]+)/i.exec(uri);
  return match ? match[1] : null;
};

const canResolve = async (host) => {
  try {
    const records = await dns.promises.resolveSrv(`_mongodb._tcp.${host}`);
    return records.length > 0;
  } catch {
    return false;
  }
};

// Ensures SRV records for a mongodb+srv:// URI can be resolved before
// Mongoose connects. Returns true when the current resolvers already work.
const ensureDnsForUri = async (uri = process.env.MONGODB_URI || '') => {
  if (!/^mongodb\+srv:\/\//i.test(uri)) return true;

  const host = srvHostFromUri(uri);
  if (!host) return true;

  if (await canResolve(host)) return true;

  const candidates = [...systemDnsServers(), ...PUBLIC_DNS];
  const previous = dns.getServers();

  for (const server of candidates) {
    try {
      dns.setServers([server]);
      if (await canResolve(host)) {
        console.warn(`[dns] system resolver was unusable; using ${server} for SRV lookups`);
        return true;
      }
    } catch {
      // Try the next resolver.
    }
  }

  dns.setServers(previous);
  console.warn(`[dns] could not resolve SRV records for ${host}; check your internet connection`);
  return false;
};

module.exports = { ensureDnsForUri };
