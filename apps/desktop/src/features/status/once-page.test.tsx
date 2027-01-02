import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { HygieneClientProvider } from "@/features/hygiene/hygiene-client"
import { PaperClientProvider, type PaperClient } from "@/features/paper/paper-client"

import { kitCode, kitValues } from "./kit-paper"
import { OncePage } from "./once-page"

const PAGE = `LOCKDOWN RECOVERY KIT
=====================
Keep this page somewhere safe, away from your devices.

Secret Key:     A1-7GH2K-M9PQR-ST3VW-XY4Z5-6789AB
Recovery code:  QRST-2345-VWXY-6789-ABCD-EFGH

Login name:     sean
Server:         https://vault.example.test
Made:           2026-10-29 on Sean's Mac
`

describe("the kit's page (D1071)", () => {
  it("reads the two values off the page as printed, and makes the code the core reads", () => {
    const values = kitValues(PAGE)
    expect(values).toEqual({ secretKey: "A1-7GH2K-M9PQR-ST3VW-XY4Z5-6789AB", recoveryCode: "QRST-2345-VWXY-6789-ABCD-EFGH" })
    expect(kitValues("nothing here")).toEqual({ secretKey: null, recoveryCode: null })
    // The same shape as `kit_code` in crates/app/src/kit_text.rs.
    expect(kitCode("A1-K7QF2", "RC4F-9K2M")).toBe("lockdown:kit:v1:A1-K7QF2:RC4F-9K2M")
  })

  it("shows both lines in groups of four, a code for a camera, and who it was made for", async () => {
    render(<OncePage page={{ title: "Your recovery kit", lines: ["a kit was made"], text: PAGE }} onClose={() => {}} />)
    const dialog = await screen.findByRole("dialog", { name: "Your recovery kit" })
    await waitFor(() => expect(dialog).toHaveFocus())
    expect(dialog).toHaveTextContent("Shown once. Print it or save it, and keep it away from your devices.")
    const paper = within(dialog).getByRole("article", { name: "Your recovery kit page" })
    expect(paper).toHaveClass("light")
    const line = (name: string) => Array.from(within(paper).getByRole("heading", { name }).nextElementSibling!.children).map((g) => g.textContent)
    expect(line("Secret Key")).toEqual(["A17G", "H2KM", "9PQR", "ST3V", "WXY4", "Z567", "89AB"])
    expect(line("Recovery code")).toEqual(["QRST", "2345", "VWXY", "6789", "ABCD", "EFGH"])
    expect(within(paper).getByRole("img", { name: "QR code of this kit, for Lockdown to scan" })).toBeInTheDocument()
    expect(paper).toHaveTextContent("Made October 29, 2026 for sean")
    const footer = dialog.querySelector('[data-slot="dialog-footer"]') as HTMLElement
    expect(within(footer).getByRole("button", { name: "I have it" })).toHaveAttribute("data-variant", "default")
  })

  it("adds how to use it on paper only, and prints each secret once", async () => {
    render(<OncePage page={{ title: "Your recovery kit", lines: [], text: PAGE }} onClose={() => {}} />)
    const paper = await screen.findByRole("article", { name: "Your recovery kit page" })
    const words = paper.querySelector("[hidden]")!
    expect(words).toHaveTextContent("Keep this page somewhere safe")
    expect(words).toHaveTextContent("https://vault.example.test")
    expect(words.textContent).not.toMatch(/A1-7GH2K|QRST-2345|LOCKDOWN RECOVERY KIT/)
  })

  it("holds the window out of screen captures while it is open", async () => {
    const protect = vi.fn((_on: boolean) => Promise.resolve(true))
    const { rerender } = render(
      <HygieneClientProvider value={{ protect, memory: () => Promise.resolve(null) }}>
        <OncePage page={{ title: "Your recovery kit", lines: [], text: PAGE }} onClose={() => {}} />
      </HygieneClientProvider>,
    )
    await screen.findByRole("dialog")
    expect(protect).toHaveBeenLastCalledWith(true)
    rerender(
      <HygieneClientProvider value={{ protect, memory: () => Promise.resolve(null) }}>
        <OncePage page={null} onClose={() => {}} />
      </HygieneClientProvider>,
    )
    await waitFor(() => expect(protect).toHaveBeenLastCalledWith(false))
  })
})

describe("printing and saving the kit page (docs/plan/38-mac-fixes.md)", () => {
  const shown = { title: "Your recovery kit", lines: ["a kit was made"], text: PAGE }

  it("prints through the host, and offers no file where the host can't keep one", async () => {
    const print = vi.fn<PaperClient["print"]>(() => Promise.resolve("done" as const))
    render(
      <PaperClientProvider value={{ print }}>
        <OncePage page={shown} onClose={() => {}} />
      </PaperClientProvider>,
    )
    await userEvent.click(await screen.findByRole("button", { name: "Print" }))
    expect(print).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("button", { name: "Save as PDF" })).toBeNull()
  })

  it("saves the page shown, and says to move the file off this computer", async () => {
    const saveKitPdf = vi.fn<NonNullable<PaperClient["saveKitPdf"]>>(() => Promise.resolve("saved" as const))
    render(
      <PaperClientProvider value={{ print: () => Promise.resolve("done" as const), saveKitPdf }}>
        <OncePage page={shown} onClose={() => {}} />
      </PaperClientProvider>,
    )
    await userEvent.click(await screen.findByRole("button", { name: "Save as PDF" }))
    expect(saveKitPdf).toHaveBeenCalledWith([], PAGE)
    expect(await screen.findByRole("status")).toHaveTextContent("Saved. Move it off this computer, to a USB drive or paper.")
  })

  it("says nothing was saved when the dialog was cancelled, and shows a refusal", async () => {
    const saveKitPdf = vi
      .fn<NonNullable<PaperClient["saveKitPdf"]>>()
      .mockResolvedValueOnce("cancelled")
      .mockRejectedValueOnce({ code: "refused", message: "the kit couldn't be saved there: read-only" })
    render(
      <PaperClientProvider value={{ print: () => Promise.resolve("done" as const), saveKitPdf }}>
        <OncePage page={shown} onClose={() => {}} />
      </PaperClientProvider>,
    )
    await userEvent.click(await screen.findByRole("button", { name: "Save as PDF" }))
    await waitFor(() => expect(saveKitPdf).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole("status")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("the kit couldn't be saved there: read-only")
  })

  it("keeps the buttons off the paper", async () => {
    render(
      <PaperClientProvider value={{ print: () => Promise.resolve("done" as const), saveKitPdf: () => Promise.resolve("saved" as const) }}>
        <OncePage page={shown} onClose={() => {}} />
      </PaperClientProvider>,
    )
    const save = await screen.findByRole("button", { name: "Save as PDF" })
    expect(save.closest('[data-slot="dialog-footer"]')).not.toBeNull()
    expect(save.closest("[data-print-hide]")).not.toBeNull()
  })
})
