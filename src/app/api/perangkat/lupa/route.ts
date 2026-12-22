import { forgetDevice } from "@/server/device";
import { mutation } from "@/server/http";

export const POST = mutation(forgetDevice);
