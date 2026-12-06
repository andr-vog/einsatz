import { describe, expect, it, vi } from "vitest";
import { render } from "@/test/render";

const clearOfflineData = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./service-worker", () => ({ clearOfflineData }));

import { ClearOfflineData } from "./ClearOfflineData";

describe("ClearOfflineData", () => {
  it("clears the offline data of the device once it is shown", () => {
    render(<ClearOfflineData />);

    expect(clearOfflineData).toHaveBeenCalledTimes(1);
  });
});
