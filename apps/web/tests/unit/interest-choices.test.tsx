// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SectorChoices } from "@/components/settings/preference-fields";
import { interestIds, interestLabelKey, sectorIds, sectorThemes, themeIds } from "@/services/preferences-service";
import * as taxonomy from "../../../api/types/sectors";
import { renderWithProviders } from "./support/render";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", async (original) => ({ ...(await original<object>()), apiRequest }));

const choices = () => screen.getAllByRole("button", { pressed: false, hidden: true }).concat(screen.queryAllByRole("button", { pressed: true, hidden: true }));
const sectorButton = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}(?!:)`) });
const disclosure = (name: string) => screen.getByRole("button", { name: `${name}: Related themes` });

describe("interest choices", () => {
  it("uses the same sector and theme identifiers as the API", () => {
    expect([...sectorIds].sort()).toEqual([...taxonomy.sectorIds].sort());
    expect([...themeIds].sort()).toEqual([...taxonomy.themeIds].sort());
    expect(sectorIds).toHaveLength(11);
    expect(new Set(Object.values(sectorThemes).flat()).size).toBe(8);
  });

  it("groups related themes under technology while keeping selections independent", async () => {
    const onChange = vi.fn();
    renderWithProviders(<SectorChoices value={["artificialIntelligence"]} availableInterests={interestIds} onChange={onChange} />);
    expect(choices()).toHaveLength(19);
    const technology = sectorButton("Information Technology");
    const ai = screen.getByRole("button", { name: "Artificial intelligence" });
    expect(technology.compareDocumentPosition(ai) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(technology).toHaveAttribute("aria-pressed", "false");
    expect(ai).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(technology);
    expect(onChange).toHaveBeenLastCalledWith(["artificialIntelligence", "informationTechnology"]);
    await userEvent.click(ai);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("keeps standard sectors usable and disables themes on older APIs", () => {
    const { unmount } = renderWithProviders(<SectorChoices value={[]} onChange={() => {}} />);
    expect(choices().filter((choice) => (choice as HTMLButtonElement).disabled)).toHaveLength(8);
    expect(choices().filter((choice) => !(choice as HTMLButtonElement).disabled)).toHaveLength(11);
    expect(screen.getByText("Theme preferences are coming soon. You can follow sectors now.")).toBeInTheDocument();
    unmount();

    renderWithProviders(<SectorChoices value={[]} availableInterests={interestIds} onChange={() => {}} />);
    expect(screen.queryByText(/Theme preferences are coming soon/)).not.toBeInTheDocument();
  });

  it("opens themes separately from selecting and keeps closed themes out of keyboard reach", async () => {
    const onChange = vi.fn();
    renderWithProviders(<SectorChoices value={[]} availableInterests={interestIds} onChange={onChange} />);
    const toggle = disclosure("Information Technology");
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(panel).toHaveAttribute("inert");
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("aria-hidden", "false");
    expect(panel).not.toHaveAttribute("inert");
    expect(within(panel).getByRole("button", { name: "Artificial intelligence" })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("labels recommendations by matched theme and still accepts sector-only responses", async () => {
    apiRequest.mockResolvedValue({ state: "ready", items: [
      { id: "alphabet", ticker: "GOOGL", name: "Alphabet", sectorId: "communicationServices", interestId: "artificialIntelligence" },
      { id: "apple", ticker: "AAPL", name: "Apple", sectorId: "informationTechnology" },
    ] });
    const { getMarketForYou } = await import("@/services/market-service");
    const result = await getMarketForYou(async () => "token", new AbortController().signal);
    expect(interestLabelKey(result.items[0].interestId ?? null)).toBe("preferences.themes.artificialIntelligence");
    expect(interestLabelKey(result.items[1].sectorId)).toBe("preferences.sectors.informationTechnology");
    expect(result.items[0].sectorId).toBe("communicationServices");
  });
});
