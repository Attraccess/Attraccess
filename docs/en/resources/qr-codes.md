# QR Codes and Kiosk Screens

<!-- llms-description: Print a QR code for a machine so people can open, start or stop it with their phone, or put its page on a shared screen. -->

People do not need to search for a machine in the app. A QR code at the machine opens it on their phone, and a kiosk screen next to it shows only this machine.

## Printing a QR Code

You need the **Update Resources** permission.

1. Open the resource.
2. Open the **⋮** menu and choose **QR Code**.
3. Choose the **Action**.
4. Click **Download**, print the picture and stick it to the machine.

![The QR Code dialog with the choice of the action and the finished code](../../_media/app/en/resources-qr-code.webp)

| Action                 | What happens after scanning                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **View**               | The page of the machine opens                                                                                                          |
| **Start**              | A session starts                                                                                                                       |
| **Start and takeover** | A session starts, even if somebody else is using the machine and [takeover](resources/creating-resources.md#allow-takeover) is allowed |
| **Stop**               | The person's own session ends                                                                                                          |

- People scan the code with the camera of their phone or with the scanner button on the **Resources** page.
- They must be signed in. The same rules apply as in the app, for example [introductions](resources/introductions.md) and [time estimates](resources/creating-resources.md#max-session-time-and-duration-estimate).
- Starting by QR code asks the required forms of the resource, as in the app.
- **Stop** does not ask [“Is the machine OK?”](resources/maintenance.md#is-the-machine-ok-when-a-session-ends).

> [!NOTE]
> The code contains the address of your Attraccess. If the address changes, print the codes again.

## Showing a Machine on a Shared Screen

A kiosk page shows only one machine and nothing else of Attraccess. It suits a tablet or computer next to the machine.

![The kiosk page of a machine with the start button and Sign out](../../_media/app/en/resources-kiosk.webp)

1. Open the resource and look at the address of the page. It ends with a number, for example `/resources/1`.
2. On the shared screen, open the same address with `/kiosk` in front: `https://attraccess.example.com/kiosk/resources/1`.
3. To sign people out automatically, add the seconds: `https://attraccess.example.com/kiosk/resources/1?autoLogoff=60`.

What people see:

- First the sign-in page. After 30 seconds without input it turns into a white screen with the logo. A touch wakes it up.
- After signing in, the page of the machine.
- With `autoLogoff`, a bar at the top runs down. Every touch or key fills it up again. When it is empty, the person is signed out. A running session continues.

> [!WARNING]
> A kiosk page does not lock the device itself. Use the kiosk mode of the browser or tablet as well, so that nobody can leave the page.

[Attraccess Companion](devices/companion.md) shows this page by itself on computers it locks.

## See Also

- [Attractap readers](attractap/overview.md): start machines with a card
- [Usage tracking](resources/usage-tracking.md): how sessions work
