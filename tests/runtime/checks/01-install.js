// The built plugin installs and starts.
errors();
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
let install = await AddonManager.getInstallForFile(Zotero.File.pathToFile(XPI));
await install.install();
await until(() => ctl()?.root, 15000);
let addon = await AddonManager.getAddonByID(PLUGIN_ID);
check("the plugin is installed and active", addon?.isActive);
same("its version is the manifest's", addon?.version, VERSION);
same("its name is the manifest's", addon?.name, PLUGIN_NAME);
check("the grid's controller exists in the main window", !!ctl() && !!ctl().viewport);
same("no error is logged", errors(), []);
return results;
