import {
  MyCustomBuildIcon,
  MyCustomCheckoutIcon,
  MyCustomDeployIcon,
  MyCustomDockerIcon,
  MyCustomIcon,
  MyCustomInstallIcon,
  MyCustomSetupIcon,
  MyCustomTestIcon,
} from "./Icons";

interface StepAppearanceInput {
  label: string;
  stepId: string;
  actionType: string;
}

export function getStepAppearance(data: StepAppearanceInput) {
  const key = (data.actionType || data.stepId || "").toLowerCase();
  if (key === "checkout")
    return { accent: "#a78bfa", Icon: MyCustomCheckoutIcon };
  if (key === "setup") return { accent: "#a78bfa", Icon: MyCustomSetupIcon };
  if (key === "install")
    return { accent: "#22d3ee", Icon: MyCustomInstallIcon };
  if (key === "build") return { accent: "#5b8cff", Icon: MyCustomBuildIcon };
  if (key === "test") return { accent: "#34d399", Icon: MyCustomTestIcon };
  if (key === "docker") return { accent: "#f472b6", Icon: MyCustomDockerIcon };
  if (key === "deploy") return { accent: "#fbbf24", Icon: MyCustomDeployIcon };

  const label = data.label.toLowerCase();
  if (label.includes("checkout") || label.includes("clone")) {
    return { accent: "#a78bfa", Icon: MyCustomCheckoutIcon };
  }
  if (label.includes("test"))
    return { accent: "#34d399", Icon: MyCustomTestIcon };
  if (label.includes("build"))
    return { accent: "#5b8cff", Icon: MyCustomBuildIcon };
  if (label.includes("deploy"))
    return { accent: "#fbbf24", Icon: MyCustomDeployIcon };
  return { accent: "#22d3ee", Icon: MyCustomIcon };
}
