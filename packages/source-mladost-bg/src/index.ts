import type { CreateSource } from "@oboapp/source-sdk";
import { createSourceWithDependencies } from "./browser.js";

export { createSourceWithDependencies };

export const createSource: CreateSource = () => {
  return createSourceWithDependencies();
};
