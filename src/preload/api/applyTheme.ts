import { existsSync, readFileSync } from "fs";
import { isAbsolute, relative, resolve } from "path";
import Properties from "../../core/Properties";
import { getLogger } from "../../utils/logger";
import { CLASSES, STORAGE_KEYS } from "../../constants";
import { alertAPI } from "./alert";
import ExtractMetaData from "../../utils/ExtractMetaData";

const logger = getLogger("applyThemeAPI");

function setThemeButtonLabel(el: HTMLElement, label: string): void {
    const labelEl = el.querySelector<HTMLElement>(".enhanced-action-label, [class*='label-']");
    if (labelEl) {
        labelEl.textContent = label;
    } else {
        el.innerText = label;
    }
    el.style.color = "white";
    el.style.fontWeight = "bold";
}

export const applyThemeAPI = {
    applyTheme: async (theme: string) => {
        logger.info("Attempting to apply " + theme);

        let themePath = "";
        if (theme !== "Default") {
            if (
                typeof theme !== "string" ||
                theme.length === 0 ||
                theme.includes("\0") ||
                theme.includes("/") ||
                theme.includes("\\") ||
                theme.includes("..") ||
                !theme.endsWith(".theme.css")
            ) {
                logger.warn(`Rejected invalid theme filename: ${String(theme)}`);
                return;
            }
            const base = resolve(Properties.themesPath);
            themePath = resolve(base, theme);
            const rel = relative(base, themePath);
            if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
                logger.warn(`Rejected out-of-bounds theme path: ${String(theme)}`);
                return;
            }
            if (!existsSync(themePath)) {
                logger.error(`Theme file not found: ${themePath}`);
                return;
            }
            const themeMetaData = ExtractMetaData.extractMetadataFromFile(themePath);

            if (themeMetaData && themeMetaData.requirements && themeMetaData.requirements.length > 0) {
                let enabledPlugins: string[] = [];
                try {
                    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.ENABLED_PLUGINS) || "[]");
                    if (Array.isArray(parsed)) enabledPlugins = parsed;
                } catch {
                    enabledPlugins = [];
                }
                const missingPlugins = themeMetaData.requirements.filter(req => !enabledPlugins.includes(req));

                if (missingPlugins.length > 0) {
                    const formattedList = missingPlugins.map(p => `• ${p}`).join("\n");
                    
                    await alertAPI.showAlert(
                        "warning",
                        "Missing Required Plugins",
                        `The theme "${themeMetaData.name || theme}" requires the following plugins to be installed and enabled first:\n\n${formattedList}`,
                        ["OK"]
                    );
                    
                    logger.warn(`Aborted applying ${theme}. Missing: ${missingPlugins.join(", ")}`);
                    return; 
                }
            }
        }
        
        const activeThemeElement = document.getElementById("activeTheme");
        if (activeThemeElement) {
            activeThemeElement.remove();
        }

        if (theme !== "Default") {
            const themeElement = document.createElement("style");
            themeElement.id = "activeTheme";
            themeElement.setAttribute("data-theme-file", theme);
            themeElement.textContent = readFileSync(themePath, "utf8");

            document.head.appendChild(themeElement);
        }

        const currentTheme = localStorage.getItem(STORAGE_KEYS.CURRENT_THEME);
        if (currentTheme && currentTheme !== theme) {
            logger.info("Disabling " + currentTheme + " as an active theme");

            const currentThemeElement = document.getElementById(currentTheme);
            if (currentThemeElement) {
                currentThemeElement.classList.remove("disabled");

                if (currentTheme !== "Default") {
                    currentThemeElement.classList.remove(CLASSES.UNINSTALL_BUTTON, CLASSES.APPLIED_BUTTON);
                    currentThemeElement.classList.add(CLASSES.INSTALL_BUTTON);
                } else {
                    currentThemeElement.classList.remove(CLASSES.APPLIED_BUTTON);
                    currentThemeElement.classList.add(CLASSES.INSTALL_BUTTON);
                    currentThemeElement.style.removeProperty("background-color");
                }

                setThemeButtonLabel(currentThemeElement, "Apply");
            }
        }

        localStorage.setItem(STORAGE_KEYS.CURRENT_THEME, theme);
        logger.info("Activating " + theme + " as the active theme");

        const newThemeElement = document.getElementById(theme);
        if (newThemeElement) {
            if (theme !== "Default") {
                newThemeElement.classList.remove(CLASSES.INSTALL_BUTTON, CLASSES.APPLIED_BUTTON);
                newThemeElement.classList.add(CLASSES.UNINSTALL_BUTTON);
            } else {
                newThemeElement.classList.remove(CLASSES.INSTALL_BUTTON, CLASSES.UNINSTALL_BUTTON);
                newThemeElement.classList.add(CLASSES.APPLIED_BUTTON, "disabled");
                newThemeElement.style.removeProperty("background-color");
            }

            setThemeButtonLabel(newThemeElement, theme === "Default" ? "Applied" : "Disable");
        }

        logger.info(`${theme} applied!`);
    },
};
