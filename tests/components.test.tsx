// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Date formatting depends on the process time zone; pin one far from UTC.
process.env.TZ = "Asia/Tokyo";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { CancelButton } from "../components/CancelButton";
import { CreateEventForm } from "../components/CreateEventForm";
import { EditEventForm } from "../components/EditEventForm";
import { EmailRequestForm } from "../components/EmailRequestForm";
import { LocalTime } from "../components/LocalTime";
import { VerifyEmailButton } from "../components/VerifyEmailButton";

const fetchMock = vi.fn();
const reply = (data: unknown) =>
  new Response(JSON.stringify({ data }), { status: 200 });
const fail = (code: string, message: string, status = 409) =>
  new Response(JSON.stringify({ error: { code, message } }), { status });
const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return {
    url,
    method: init.method,
    body: init.body ? JSON.parse(String(init.body)) : undefined,
  };
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  router.push.mockReset();
  router.refresh.mockReset();
  fetchMock.mockReset();
});
afterEach(cleanup);

describe("CancelButton", () => {
  it("asks for a second click, and cancels nothing until it gets it", async () => {
    const user = userEvent.setup();
    render(<CancelButton token="tok" eventId="e1" />);

    await user.click(screen.getByRole("button", { name: "Cancel my spot" }));
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep my spot" }));
    expect(screen.getByRole("button", { name: "Cancel my spot" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes the registration and returns to the event after the confirming click", async () => {
    fetchMock.mockResolvedValue(reply({ promotedName: null }));
    const user = userEvent.setup();
    render(<CancelButton token="tok" eventId="e1" />);

    await user.click(screen.getByRole("button", { name: "Cancel my spot" }));
    await user.click(
      screen.getByRole("button", { name: "Yes, cancel my spot" }),
    );

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1"));
    expect(lastCall()).toMatchObject({
      url: "/api/registrations/tok",
      method: "DELETE",
    });
  });

  it("shows the server's message and stays on the page when cancelling fails", async () => {
    fetchMock.mockResolvedValue(
      fail("REGISTRATION_NOT_FOUND", "Registration not found", 404),
    );
    const user = userEvent.setup();
    render(<CancelButton token="tok" eventId="e1" />);

    await user.click(screen.getByRole("button", { name: "Cancel my spot" }));
    await user.click(
      screen.getByRole("button", { name: "Yes, cancel my spot" }),
    );

    expect(await screen.findByText("Registration not found")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(
      (
        screen.getByRole("button", {
          name: "Yes, cancel my spot",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
});

describe("EmailRequestForm", () => {
  const props = {
    endpoint: "/api/events/e1/resend-link",
    label: "Email you signed up with",
    buttonText: "Email me my link",
    sentText: "If that email is registered, we sent it.",
  };

  it("posts the email and then shows only the non-committal confirmation", async () => {
    fetchMock.mockResolvedValue(reply({ requested: true }));
    const user = userEvent.setup();
    render(<EmailRequestForm {...props} />);
    expect(screen.queryByRole("status")).toBeNull();

    await user.type(screen.getByLabelText(props.label), "me@example.com");
    await user.click(screen.getByRole("button", { name: props.buttonText }));

    expect((await screen.findByRole("status")).textContent).toBe(
      props.sentText,
    );
    expect(lastCall()).toEqual({
      url: props.endpoint,
      method: "POST",
      body: { email: "me@example.com" },
    });
  });

  it("shows the rate-limit message and keeps the form so the user can try again later", async () => {
    fetchMock.mockResolvedValue(
      fail("RATE_LIMITED", "Too many requests, please try again later", 429),
    );
    const user = userEvent.setup();
    render(<EmailRequestForm {...props} />);

    await user.type(screen.getByLabelText(props.label), "me@example.com");
    await user.click(screen.getByRole("button", { name: props.buttonText }));

    expect(
      await screen.findByText("Too many requests, please try again later"),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("EditEventForm", () => {
  const event = {
    token: "mgr",
    title: "Meetup",
    startsAt: "2027-03-01T01:00:00.000Z",
    capacity: 5,
  };

  it("sends only the fields that changed, and reports who was moved off the waitlist", async () => {
    fetchMock.mockResolvedValue(reply({ promotedCount: 2 }));
    render(<EditEventForm {...event} />);

    fireEvent.change(screen.getByLabelText("Capacity"), {
      target: { value: "8" },
    });
    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(lastCall()).toEqual({
      url: "/api/manage/mgr",
      method: "PATCH",
      body: { capacity: 8 },
    });
    expect((await screen.findByRole("status")).textContent).toBe(
      "Saved. 2 people were moved off the waitlist (those with a confirmed email were notified).",
    );
  });

  it("does not call the server when nothing changed", () => {
    render(<EditEventForm {...event} />);

    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("No changes to save.");
  });

  it("pre-fills the start time in the viewer's time zone", () => {
    render(<EditEventForm {...event} />);
    // 01:00 UTC is 10:00 in Asia/Tokyo.
    expect(
      (screen.getByLabelText(/Date and time/) as HTMLInputElement).value,
    ).toBe("2027-03-01T10:00");
  });
});

describe("CreateEventForm", () => {
  function fillRequired() {
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Party" },
    });
    fireEvent.change(screen.getByLabelText(/Date and time/), {
      target: { value: "2027-03-01T10:00" },
    });
    fireEvent.change(screen.getByLabelText("Capacity"), {
      target: { value: "20" },
    });
  }

  it("leaves organizerEmail out of the request when it is empty, and lands on the manage page", async () => {
    fetchMock.mockResolvedValue(reply({ id: "e1", manageToken: "mgr9" }));
    render(<CreateEventForm />);
    fillRequired();

    fireEvent.submit(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith("/manage/mgr9"),
    );
    const { url, method, body } = lastCall();
    expect([url, method]).toEqual(["/api/events", "POST"]);
    expect(body).toEqual({
      title: "Party",
      startsAt: "2027-03-01T01:00:00.000Z", // 10:00 Tokyo
      capacity: 20,
    });
  });

  it("sends the organizer email when one is typed", async () => {
    fetchMock.mockResolvedValue(reply({ id: "e1", manageToken: "mgr9" }));
    render(<CreateEventForm />);
    fillRequired();
    fireEvent.change(screen.getByLabelText("Your email (optional)"), {
      target: { value: " boss@example.com " },
    });

    fireEvent.submit(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastCall().body).toMatchObject({
      organizerEmail: "boss@example.com",
    });
  });
});

describe("VerifyEmailButton", () => {
  it("confirms with a POST to the spot's verify endpoint and refreshes the page", async () => {
    fetchMock.mockResolvedValue(reply({ emailVerified: true }));
    const user = userEvent.setup();
    render(<VerifyEmailButton token="tok" />);

    await user.click(screen.getByRole("button", { name: "Confirm my email" }));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({
      url: "/api/registrations/tok/verify",
      method: "POST",
    });
  });

  it("shows the server's message and does not refresh when confirming fails", async () => {
    fetchMock.mockResolvedValue(
      fail("REGISTRATION_NOT_FOUND", "Registration not found", 404),
    );
    const user = userEvent.setup();
    render(<VerifyEmailButton token="tok" />);

    await user.click(screen.getByRole("button", { name: "Confirm my email" }));

    expect(await screen.findByText("Registration not found")).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("LocalTime", () => {
  const iso = "2027-01-01T00:00:00.000Z";

  it("shows the browser's local time once running in a browser", () => {
    render(<LocalTime iso={iso} />);
    // Midnight UTC is 9:00 in Asia/Tokyo (format depends on the locale).
    expect(screen.getByText(/0?9:00/)).toBeTruthy();
  });

  it("renders a labelled UTC time on the server, which cannot know the viewer's zone", () => {
    const html = renderToString(<LocalTime iso={iso} />);
    expect(html).toContain("12:00 AM UTC");
    expect(html).toContain(`dateTime="${iso}"`);
  });
});
