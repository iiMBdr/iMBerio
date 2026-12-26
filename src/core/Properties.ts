import { existsSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import { CHANNEL } from "../constants/channel";

function resolveIsolatedDataPath(): string | null {
    const envDir = (process.env.IMBERIO_DATA_DIR || "").trim();
    if (envDir) return envDir;
    try {
        const exeDir = dirname(process.execPath);
        if (existsSync(join(exeDir, "imberio-portable-data.flag"))) {
            return join(exeDir, "user-data");
        }
    } catch {
        // Ignore filesystem errors during early bootstrap
    }
    return null;
}

class Properties {
    public static themeLinkSelector: string = "head > link[rel=stylesheet]";

    public static readonly isolatedDataPath: string | null = resolveIsolatedDataPath();

    private static baseDataPath: string = process.platform === "win32"
        ? process.env.APPDATA || join(homedir(), "AppData", "Roaming")
        : process.platform === "darwin"
            ? join(homedir(), "Library", "Application Support")
            : process.env.XDG_CONFIG_HOME || join(homedir(), ".config");

    public static enhancedPath = Properties.isolatedDataPath || join(Properties.baseDataPath, CHANNEL.userDataName);

    public static themesPath = join(Properties.enhancedPath, "themes");
    public static pluginsPath = join(Properties.enhancedPath, CHANNEL.pluginsDirName);
}

export default Properties;