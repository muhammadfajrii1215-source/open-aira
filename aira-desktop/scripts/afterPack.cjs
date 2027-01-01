const fs = require('fs');
const path = require('path');

/**
 * Pure-JS Windows executable icon & PE VersionInfo patcher using `resedit`.
 * Avoids downloading `winCodeSign-2.6.0.7z` (which fails on Windows without
 * symlink privileges/Admin) while still embedding Open-Aira's real icon and
 * metadata directly into `Open-Aira.exe`.
 */
async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const icoPath = path.resolve(__dirname, '../assets/icon.ico');

  if (!fs.existsSync(exePath)) {
    throw new Error(`[afterPack] Executable not found: ${exePath}`);
  }
  if (!fs.existsSync(icoPath)) {
    throw new Error(`[afterPack] Icon file not found: ${icoPath}`);
  }

  const ResEdit = require('resedit');
  const exeData = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  // 1. Replace embedded icon group with Open-Aira icon.ico
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = existingGroups[0]?.id ?? 1;
  const lang = existingGroups[0]?.lang ?? 1033;

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    groupId,
    lang,
    iconFile.icons.map((item) => item.data)
  );

  // 2. Replace PE VersionInfo strings (ProductName, FileDescription, etc.)
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList[0] ?? ResEdit.Resource.VersionInfo.createEmpty();
  const ver = String(context.packager.appInfo.version || '0.1.0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  while (ver.length < 4) ver.push(0);

  vi.setFileVersion(ver[0], ver[1], ver[2], ver[3], lang);
  vi.setProductVersion(ver[0], ver[1], ver[2], ver[3], lang);
  vi.setStringValues(
    { lang, codepage: 1200 },
    {
      ProductName: 'Open-Aira',
      FileDescription: 'Open-Aira — Local-First 3D VRM AI Companion',
      CompanyName: 'Open-Aira Contributors',
      InternalName: 'Open-Aira',
      OriginalFilename: exeName,
    }
  );
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`[afterPack] Embedded Open-Aira icon & PE metadata into ${exeName}`);
}

module.exports = afterPack;
