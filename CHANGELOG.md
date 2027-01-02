# Changelog

All notable changes to the Revel Frontend are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.74.1] - 2027-01-02

### Fixed
- **Access guide**: the text for "May exceed capacity" now says that a guest needs an invitation link with this permission. (#1673)
- **Cover images**: the recommended size for organization, event and series covers is now 1200×630 px, the size that the crop frame keeps. (#1665)
- **Crop window** for covers, logos and profile pictures: (#1665)
  - You can no longer zoom out past the point where the image fills the frame.
  - The image stays over the whole frame when you zoom out with the slider or resize the window, so the saved image is the one in the frame.
- **Potluck items of other people**: (#1663)
  - The event page shows their edit and delete buttons to owners and to staff with the "Manage potluck" permission, including the settings of one event.
  - Staff who can manage the event but not the potluck no longer see these buttons.
- **Seating map**: the event page no longer offers or opens it while the event does not allow you to take part. (#1574)
- **Logo and cover in the organization settings**: (#1629)
  - A refused upload or removal shows its error, and the page no longer says that all is saved.
  - The next save tries a refused change again.
  - A new crop of the same file is saved.
  - The page does not reload after a saved image, so unsaved tags and messages stay.
  - A save that ends after you open the settings of another organization keeps your edits there.
  - A refused save of the settings shows its error also when you are on another page by then.
- **Profile picture**: a refused upload or removal shows its error and no success message. (#1658)
- **Image fields**: (#1658)
  - A valid file clears the error about the file before it.
  - The keyboard focus stays on the logo field of a developer app after a failed upload.
- **Cover on the organization page**: the edges of the photo fade into the blurred background, so no hard line shows and the whole photo stays visible. (#1409)

## [2.74.0] - 2027-01-01

### Changed
- **Account deletion**: the text above the delete button now says that organizers' sales records are kept without your name, as described in the privacy policy. (#1661)

### Fixed
- **Image cropper**: (#1655)
  - A round crop saved as a JPEG, such as a profile picture, has white corners instead of black ones.
  - A cropper that you close while it converts an iPhone (HEIC) photo releases the photo.
  - After Save, the keyboard focus returns to the image field that you changed, or to the Upload button of a profile picture.
- **Guest list of an event**: (#1652)
  - "Load more" adds the next names below the names that are already there.
  - The list updates after you answer an RSVP.
- **"Change response" after an RSVP**: it starts from your last saved answer and note. (#1652)
- **Staff permissions for one event**: a right that the event settings do not name follows the staff member's general permissions, so the site no longer hides such an action. (#1661)

## [2.73.0] - 2026-12-31

### Added
- **Hosts and staff in the guest list**: the guest list of an event shows "Host" next to the owner and "Staff" next to staff members of the organization. (#1649)
- **A hint for hidden hosts and staff**: (#1650)
  - Owners and staff who attend their event and are set to "Never visible" see that guests do not see them, with a link to the setting.
  - They can dismiss the hint, and one dismissal covers all events in that browser.
  - There is no hint when the event hides its guest list from guests.

## [2.72.1] - 2026-12-31

### Fixed
- **Logo and cover of an event series**: you can upload both images in the series settings again. (#1653)
  - The image cropper now opens on the screen.
  - Escape in the cropper no longer closes the settings.

## [2.72.0] - 2026-12-31

### Added
- **A note with a ticket purchase**: buyers with and without an account can write one optional note for the organizers at checkout, with up to 200 characters. (#1637)
  - The checkout shows the note when the event accepts notes.
  - The organizer now finds this setting on ticketed events too.
  - The organizer reads the note on each ticket of the purchase, in the ticket list.
- **Pronouns of guests**: people without an account can give their pronouns, if they want, with an RSVP or a ticket purchase. (#1637)
  - The ticket list shows them next to the name of the guest.
- **Questionnaires for guests**: people without an account can answer the questionnaires of an event, when the organizer turns this on. (letsrevel/revel-backend#2118)
  - The new setting is in the event editor, the recurring event wizard and the series template.
  - The event page shows guests a link to the questions.
  - Guests answer one questionnaire after another and confirm all answers with one email.
  - The answers go to the organizers only after a click on a button on the page that the email opens.
  - The browser keeps unfinished answers in the open tab, so that a reload within 24 hours does not lose them.
  - A personal link in the emails opens a page where guests can delete their answers.
  - Organizers see when a guest deleted the answers, and the result of the review stays.
  - If one of the questionnaires has a file question, people still need an account to answer.
  - On these events, guests confirm an online ticket purchase by email before they pay, unless their invitation link skips the questions.

### Changed
- In English, dates show the day before the month and use a 24-hour clock. (#1628)
- A guest with an invitation link to a private event now gets the login page instead of "not found" on its questionnaire pages, when the event does not take answers from guests. (letsrevel/revel-backend#2118)
- A ticketed event that already accepts notes now shows the note at checkout. (#1637)
  - On these events, "Buy" always opens the checkout window first.
- A guest's own name now also fills the first ticket when they buy several tickets, until they type another name there. (#1637)

### Fixed
- **Failed requests**: a request that fails for a moment no longer looks like a refusal or an empty list. (#1622, #1592)
  - The organizer area shows a temporary error in place of "Access Denied" or "Organization not found".
  - A real refusal still shows the same page as before.
  - The temporary error page has a "Try again" button.
  - The event page says that your status did not load, and offers to try again.
  - Until the status is there, the event page offers no tickets and no RSVP.
  - In a series, the ticket tiers of a season pass, the pass holders and the past occurrences show an error with a retry button.
  - The season pass forms now offer all tiers of an event with more than 100 tiers.
- **Change RSVP**: a "no" or a "maybe" now waits for the server. (#1612)
  - When the request fails, the page shows the reason and keeps your note.
  - A second click during the request sends nothing.
- **Membership requests**: the details of a decided request no longer show "Approve" and "Reject". (#1598)
- **Day membership ticket types**: the help text of the ticket limit now says that the limit of the event applies too. (#1635)
- **Forms on a phone**: the ticket type form and the forms in the event editor now fit a narrow screen in every language, so you no longer scroll sideways to reach "Save Changes". (#1623)
- **Tags of a recurring event are saved**: the tags that an organizer types in the recurring event wizard are now saved on the new series. (#1324)
  - The tag filter finds all dates of the series, also the dates that are created later.
  - The event pages do not show the tags of the series yet.
  - If the tags cannot be saved, the series is still created and a message tells the organizer.
  - The wizard shows the tag input only to people who can edit event series.
- **Tag spelling in the event editor**: after a save, each saved tag shows the spelling that is stored, without a reload. (#1325)
  - A tag that is added during the save needs another save.
- **Tags in the organization settings**: unsaved tag changes stay when the page data reloads, and two quick saves do not send the same tag twice. (#1326)
  - If the tags cannot be saved, the page tells the organizer, keeps the changes, and still saves the other settings.
  - If the same save uploads a new logo or cover, the page still reloads, and this message and the unsaved tags are lost.
- A guest can now type a space in their first and last name at checkout. (#1641)
- The profile page now accepts pronouns with up to 100 characters instead of 10. (#1637)
- On a narrow desktop window, organizers can now scroll the RSVP attendee table to the actions in its last column. (#1637)
- On a phone, long names in an event's attendee list, long pronouns, and long emails on a questionnaire submission no longer make the page wider than the screen. (#1637)
- When the request to delete the data of a day member ticket does not reach the server, the page now keeps the ticket and shows the error. (letsrevel/revel-backend#2118)
- When a guest confirms a ticket by email and a payment is due, the page now continues to the payment. (#1267)
  - When the order is no longer stored, the page tells the guest to order again.
- A guest who opens a used confirmation link again now sees "Already confirmed" in every language, and no longer "Confirmation Failed" with a useless "Try Again". (#1267)
- When a person deselects an option in a questionnaire, answers two or more levels below it are no longer sent, and these questions no longer block the form. (letsrevel/revel-backend#2118)

## [2.71.0] - 2026-12-30

### Added
- **Checkboxes on events and ticket types**: organizers can add up to three checkboxes to an event and to each ticket type, for example to accept house rules. (#1610)
  - Each checkbox has a formatted text and can be required or optional.
  - Organizers can edit, reorder and remove the checkboxes.
  - The event editor, the ticket type form, the recurring event wizard and the series template have them.
  - Buyers with and without an account answer them at checkout.
  - On an event without tickets, people answer them when they say yes.
  - Buyers of a series pass answer the checkboxes of all its upcoming events and ticket types in one list.
  - The checkboxes always start unticked.
  - Links in a text open in a new tab.
  - If the organizer changes a text during a checkout, the new text shows unticked and the cart stays.
  - An event with a required checkbox cannot be on sale on Eventbrite, and the editor warns before a save stops a live sale there.
  - Staff can read the stored answers of a ticket, an RSVP and a day membership, with the texts as the person saw them.
- **Day memberships for other people**: one person can now buy several day membership tickets, for themselves and for other people. (#1611)
  - Organizers allow it for each ticket type with a limit above 1, after they confirm a notice.
  - Buyers with and without an account enter the name and email of each other person at checkout.
  - The names and emails cannot be changed after the purchase.
  - Each person gets an email with their own ticket and a link to their own ticket page, and needs no account.
  - The email has the ticket as a PDF and, where the platform supports it, as a wallet pass.
  - The ticket page has the same files.
  - The ticket page shows the QR code, the texts of the organizer and the stored data.
  - The person can delete their data on that page until the check-in.
  - The person also gets an email when their ticket or the event is cancelled.
  - Buyers see who each ticket is for, and when the data of a person was deleted.
  - The checkout says when a ticket cannot be bought for a person.
  - A person becomes a day member only at the check-in.
  - Staff confirm the name first when they check in without the person's own QR code.
  - The member register shows if a membership was accepted at the check-in, or if staff informed the person.

### Changed
- A "yes" to an event without tickets now shows as "You're attending" only after the server accepted it. (#1610)
- A ticket type that grants a day membership no longer has a fixed limit of one ticket for each person. (#1611)
- The frontend now needs backend 3.39.0 or later. (#1610, #1611)

### Fixed
- Screen readers no longer miss the name of the ticket limit field in the ticket type form. (#1611)
- A refused "yes" to an event without tickets now always shows the reason. (#1610)
  - The dialog and the note stay open, unless the person can no longer attend the event.
- After a step back from the payment page, the event page now shows the pending ticket without a reload. (#1610)
- In the RSVP dialog for guests, a click on an answer is no longer lost when the email field is empty or wrong. (#1610)
- A link in a formatted text now keeps its full contrast when the mouse is on it. (#1610)
- The "Log in" link in the guest checkout and in the RSVP dialog for guests is now underlined. (#1610)

## [2.70.0] - 2026-12-29

### Added
- Organizers can now read the guide "Who can get in" in the organization admin, in all six languages. (#1603)
  - It explains who can open an event, who can take part, and what an invitation can allow.
  - The visibility and type of an event and the invitation forms link to it.

### Fixed
- The capacity option of an invitation now says that it also allows one ticket when the event or the ticket type is sold out, and names its limits. (#1603)
- The free-ticket option of an invitation link now names its limits: one ticket, not for a guest without an account, and not for a series pass. (#1603)
- The member dialog now describes correctly what an active, paused, banned or blacklisted person can still do. (#1605)
  - The ban and blacklist confirmations now also say that a "yes" to an RSVP event that has not started becomes "no", that the person leaves the waitlists, and that their tickets stay.
  - The blacklist page and its dialog no longer say that the person cannot open any event.

## [2.69.0] - 2026-12-29

### Added
- A ticket card now offers one ticket of a sold-out tier to a person who may exceed the capacity, for example with an invitation. (#1597)
  - This ticket must be the only one in the cart.
- The page of an ended invitation link now lets a guest change an earlier answer to "no" or "maybe". (#1597)
- Membership requests now show the blacklist entries with a similar name. (#1597)
  - Staff can still approve the request.
- A member register entry now shows when its automatic link waits for the name check. (#1597)
- Organizers now see a warning before a change to one event stops its ticket sale on an outside platform. (#1597)
  - It shows for a new visibility, type, series or admission questionnaire in the event editor, and before they publish, close or cancel the event.
  - Tickets that are already sold stay.
- The report of an outside listing now explains why Revel stopped the sale, or that it could not stop it. (#1597)

### Changed
- A cancelled or finished event no longer offers a new "yes", also not to staff on the attendee page. (#1597)
  - An existing "yes" stays visible, and an existing answer can still change to "no" or "maybe".
  - Staff can no longer add an RSVP to such an event.
- After a guest answers "no" or "maybe", the title of the confirmation is now "Answer received", because an email comes only if the answer can be saved. (#1597)
- The frontend now needs backend 3.38.0 or later. (#1597)

### Fixed
- The RSVP cards of a finished or cancelled event now have the title "Change your answer", and the guest card also uses this text on its button. (#1604)
- A person with a waitlist offer now sees the ticket that they can still buy, instead of "Sold out". (#1597)

## [2.68.0] - 2026-12-27

### Added
- The recurring-event wizard and the template dialog now show more of the setting warnings of the event editor: invitation requests, guest attendance, check-in time, and an RSVP deadline on a ticketed event. (#1327)
- The membership tier form now warns when the chosen questionnaire is not published. (#1338)
- The season pass form now warns when a saved pass has fewer than two upcoming events. (#1345)

### Changed
- The potluck controls and the seating page now read a staff permission override for one event as the server does: the override replaces the default permissions, so an action that it does not list is not allowed. (#1512)
- The season pass forms now pre-select open events only. (#1345)
  - Other events stay in the list, and organizers can still select them.
- The warning about a public ticket tier that few people can buy now links to the visibility of the tier. (#1338)
- The overview now shows "+" after the number of affected events when there can be more. (#1345)

### Fixed
- Event structured data and the timezone notes on the event page now name the venue's city, as the rest of the page does, and structured data also gives the venue's street address. (#1552)
- The static sitemap no longer lists the login and register pages, which search engines are told not to index. (#1559)
- Organization pages, poll pages and `/events/{id}` pages with `null` or `undefined` in the address now answer "not found" without a request to the backend. (#1479)
- The staff permissions editor no longer shows the old permissions when you reopen it right after a save. (#744)
  - The editor also stays open until the save ends.
- A discount code keeps its selected ticket tiers when the tier list loads only in part. (#1340)
  - Before, the next save removed the tiers that did not load.
- The warning about an unused discount currency no longer counts free and pay-what-you-can tiers, because a code does not apply to them. (#1345)
- The event editor now also warns that guests need an invitation link when the questionnaire comes from the event series. (#1330)
- The season passes tab now shows an error with a retry button when the passes do not load, instead of "No passes yet". (#1345)
- Errors about the sales dates of a season pass now show next to the date field. (#1345)
- A setting hint that is dismissed in one browser tab stays dismissed when another tab dismisses a different hint. (#1338)

## [2.67.0] - 2026-12-26

### Added
- Staff now see a warning when they check in a banned person, sell them a ticket at the door, or create or change an RSVP for them.
  - The action goes through, and staff decide what to do.
  - The warning stays on screen until staff close it or the session ends.

### Changed
- The warning about a banned person now names the organization, also when staff confirm a payment.
- When a door sale or an RSVP is refused, for example because the event is cancelled or finished, the message now says what was not saved and why.
  - When the server gives no clear answer, the message asks staff to reload the page and check before they try again.
- Changing or deleting an RSVP on the attendees page now updates the list without a full page reload.
- The invitation option to exceed the attendee limit now says that it applies to RSVP events only.
- Notification settings now also warn owners and staff when the alert for disputed payments is off.
- Poll results show "Name not available" for a voter without a visible name, instead of a short user id.
- After a guest answers an RSVP with "no" or "maybe", the confirmation now says that an email follows if the answer can be saved.

### Fixed
- Referrers who return from the Stripe payout setup now arrive on their referral settings page.
  - Before, the page was not found.
  - The browser's Back button also works there after the return.

## [2.66.0] - 2026-12-25

### Added
- Confirming an offline payment from the event's ticket list or a series pass's holder list now warns staff when the holder is banned from the organization, and notification settings list the new staff alert for payments received from a banned person.

## [2.65.0] - 2026-12-24

### Added
- Owners and staff now see that the "Who Can Purchase" and membership tier limits do not apply to them: under "Who Can Purchase" in the ticket editor, and above the tickets on the event page when a ticket has one of these limits. (#1582)
- Organizers can now choose how long before the event check-in opens: from the event start up to 24 hours before, or at an exact time. The default is 1 hour before the start. The event editor and the recurring series wizard show the opening time that applies, and a series template edit can apply the choice to future dates. (letsrevel/revel-backend#1996)

### Changed
- An event without an exact check-in opening time now opens check-in 1 hour before its start. Before, it opened at the start. This also applies to existing events. (letsrevel/revel-backend#1996)
- The check-in warnings in the event editor and the ticket editor now use this opening time. (letsrevel/revel-backend#1996)

### Fixed
- When a recurring series cannot be created because of a value in the form, the wizard now shows the reason, at the field where possible. Before, most reasons were replaced by a general message.

## [2.64.3] - 2026-12-23

### Fixed
- The buttons on pages that open from an email link now work when scripts are off or did not load yet. Before, the page answered with an error. This applies to email verification, ownership transfer, member invitations and the last step of a sign-in with another provider. Two steps still need scripts: to enter a two-factor code, and to decline an ownership offer. (#1576)
- When an email change is refused with scripts off, the page now shows the reason. Before, it said that the link was not valid. A link that was used before now says so, with and without scripts. (#1576)
- The log in link in the page header returns to a clean address on the pages that confirm or cancel an ownership transfer, and on the sign-in steps. (#1576)

## [2.64.2] - 2026-12-23

### Fixed
- The community-first event platform and club membership pages now give the right fee for online membership payments, in all six languages: 1.5% with no fixed fee. Paid tickets stay at 1.5% + €0.25 per transaction, and Stripe's processing fee comes on top of both. What Revel charges does not change.
- The general price texts on the privacy-focused events and self-hosted event platform pages now name both fees: 1.5% + €0.25 on ticket orders, and 1.5% with no fixed fee on membership payments. The fee calculator text now says the fee applies per ticket order, and the AI summary file (`llms.txt`) lists the membership fee.
- Organization owners and staff can get a ticket that is limited to a membership tier, also when they do not hold that tier. A member who just received the tier can get it at once.
- "Sign in to check eligibility" on a ticket that is limited to a membership tier is now a link to the login page.

## [2.64.1] - 2026-12-23

### Fixed
- A member who holds the required membership tier can get a ticket that is limited to that tier. Before, the event page showed "Not Eligible" to everyone.

## [2.64.0] - 2026-12-23

### Added
- Event and series pages end with one line: "Powered by Revel. Organizing something yourself? See how it works", with a link to the home page. People who already organize on Revel do not see it, and custom domains and embeds keep their own line.

## [2.63.0] - 2026-12-22

### Added
- The demo login list has the event hall's staff account (Paul Wimmer, Werk Halle). A visitor with `?persona=venue` sees it directly after the owner account. (#1563)

## [2.62.1] - 2026-12-22

### Fixed
- Self-hosted instances no longer compete with letsrevel.io in search results for Revel's home and landing pages. (#1359)
  - On any other host, these pages name letsrevel.io as the original, and the static sitemap leaves them out.
  - Events, organizations, series, listings and legal pages of an instance do not change.
  - Operators with their own marketing pages set the new `PUBLIC_CANONICAL_ORIGIN` variable to their own origin.
- A public page stays readable when one of its scripts fails to load on the first visit. Before, an error page that search engines must not index replaced it. Links still work; buttons that need the script work again after a reload. Signed-in pages and pages with a form to send, such as sign-in or a poll, still show the error page. (#1558)

## [2.62.0] - 2026-12-22

### Added
- Demo only: a `?persona=` link (for example `?persona=larp`) tailors the demo. The login page shows the account of that persona first, and the events and organizations lists start filtered to its tag. The filter is a default that you can remove. Other installations ignore the parameter. (#1551)

### Changed
- Event and organization page titles now give search engines more context. (#1549)
  - Event titles include the month, year and city (for example "Cuddle Party · Jun 2026 · Vienna | Revel").
  - Organization titles include the city.
  - Social cards keep the plain name.

## [2.61.0] - 2026-12-21

### Added
- Organizers can connect an AI assistant (Claude, ChatGPT or Gemini) to Revel. The Integrations page has a new "Connect an AI assistant" section with the server URL, the steps for each assistant and a note that the assistant never gets data about other people. Owners also see a card on the organization welcome page. Visible only when the backend turns the MCP server on. (#1546)

## [2.60.1] - 2026-12-21

### Fixed
- Check-in: a refusal by the check-in window replaces an older error in the confirm dialog. Only the window warning shows. (#1534)
- Check-in: a scan that the check-in window refuses no longer replaces an open "Check in anyway" prompt or ticket dialog. A message shows instead. (#1534)
- Member register: after the server turns off account-less subscriptions, "Add subscription" is hidden for all people on the members page until reload. (#1537)
- You stay signed in when a session renewal gets a page that is not from Revel (for example a hotel or airport Wi-Fi login page) or an unexpected error. Only a refused renewal signs you out. (#1515)
- A session renewal that gets no answer now stops after 15 seconds and is tried again later. Before, it could wait until the browser gave up, and actions waited behind it. (#1515)
- An action that fails while the app is renewing your session after repeated server errors is now sent again once the session is renewed, instead of showing an error. (#1514)
- A tab that signed in again on its own as the account of another tab now keeps that session and loads the page again for that account. Before, it reset the session and signed in once more. (#1519)
- After a session renewal that got no answer, the session now also recovers when the server handled that renewal late. (#1533)

## [2.60.0] - 2026-12-21

### Added
- Member register: staff who can manage both members and subscriptions can open a subscription on an offline plan for a register entry that has no account. The person gets no access and no notices. Staff can record, edit and void its payments, and cancel or uncancel it. Pause, resume, revive and plan change are not offered for it. When the entry is later linked to an account, the subscription and its payments move to that account. Visible only when the backend turns the feature on. (#1523)

### Changed
- Subscription and payment lists show the register entry's name and email, and a "No account" badge, for a subscription without an account. (#1523)
- Ending, editing, merging or unlinking a register entry, or approving an application with a link, now says when the Manage subscriptions permission is missing because a live subscription would be cancelled or moved. Other refusals show the server's specific reason, for example when an entry with recorded payments cannot be deleted. (#1523)
- Shared labels such as "Unknown User" and "Remove …" now follow the UI language. (#1360)

## [2.59.0] - 2026-12-20

### Added
- Check-in: when a scan or a manual check-in is refused because check-in is not open yet or has closed, staff see the window times (in the event's timezone) and can choose "Check in anyway". This works for tickets, series passes and membership cards. Needs backend 3.26.0 or later. (#1526)
- Complimentary tickets: comp tickets (box office or invitation) show "Complimentary" in the check-in and confirm-payment dialogs instead of a price field, and no longer offer "Revert to Pending". At checkout, an invitee whose invitation waives the purchase sees "Complimentary" as the total for a single ticket. Needs backend 3.26.0 or later. (#1530)

### Changed
- API client regenerated for backend 3.26.0. (#1526, #1530)

### Fixed
- Sign-in no longer drops on iOS Safari after the app was in the background.
  - Opening or reloading a page now reuses the current session instead of renewing it every time.
- Without "Remember me", you now stay signed in for 24 hours after the session was last renewed, also when you close the browser.
  - The session renews about once an hour while you use the app.
  - Before, closing the browser signed you out, and some mobile browsers did that on their own.
  - With "Remember me" you stay signed in for 30 days, as before.
  - Custom domains are unchanged: closing the browser still signs you out there.

## [2.58.0] - 2026-12-19

### Added
- Ticket tiers: organizers can set refund brackets and the self-cancellation deadline to the minute. Editing a refund policy that was set to the minute no longer rounds it to whole hours. The cancellation summary at checkout shows the same precision ("1 hr 30 min", "2 days"). Two brackets can't fall in the same hour before the event yet; the form says so. Needs backend 3.23.0 or later. (#1521)

### Changed
- API client regenerated for backend 3.24.0. (#1524)

### Security
- Single sign-on: a sign-in is now tied to the browser that started it, on the main site and on custom domains. (#1522)

## [2.57.1] - 2026-12-18

### Fixed
- A signed-in session no longer gets stuck during a rare sequence of token renewals: a renewal that loads your profile right after it always completes, and a page that loaded while the server was unreachable shows your data once the session comes back. (#1500, #1501)
- A server error during a session renewal no longer makes the browser retry it every minute without end. The session stays, and renews again when you return to the tab, come back online or open another page. (#1500)
- When the server ends your session while you are on a signed-in page, you now go to the sign-in page, and return to the same page after you sign in. Before, the page stayed open with empty sections. (#1089)
- When another account signs in in a different tab and your session renews as that account, the old page no longer carries on as the new account. The page reloads, and a tab that stays open shows a notice with a Reload action. (#1500)
- The shared date and time picker (announcement schedule, poll closing time and other forms) no longer wipes the field while you type or pick a time, and keeps the value on iPhone and iPad. Date fields now fit on phones, and the announcement form and announcement cards fit on a phone screen. (#1517)

_Deployment: no backend change in this release. It works with backend 3.20.0 or later (production runs 3.22.0)._

## [2.57.0] - 2026-12-17

### Changed
- Sign-in links now ask for a click to continue. The email verification link shows the address it confirms and a "Continue" button, and a single sign-on return asks before it signs you in when the sign-in was not started from this site, or when you are already signed in. If you are already signed in, the page says which account you leave. (#1508)
- Invitations now need an explicit accept. Signing in no longer joins an organization or accepts an event invitation on its own: after sign-in you go to the invitation page, where you accept it or choose "Not now" to go back. (#1508)

### Fixed
- Formatted descriptions keep their content inside their own box. Wide content, such as a table, scrolls inside the box. (#1508)

_Deployment: no backend change in this release. It works with backend 3.20.0 or later (production runs 3.20.4)._

## [2.56.1] - 2026-12-16

### Fixed
- Changing the slug of an event in the editor no longer fails with "changed elsewhere" when nobody else edited the event. (#1506, revel-backend#1921)

## [2.56.0] - 2026-12-16

### Added
- **Group tickets**: an organizer can set "People per ticket" on a ticket tier, for example 2 for a couples ticket. (#1485, revel-backend#1770)
  - The price is for the whole group, and buyers choose a number of groups.
  - The group gets one ticket that admits everyone. Scanning it at the door checks in the whole group at once.
  - The checkout asks for the ticket holder's name, and for every person's name only when the tier requires it.
  - Tickets and ticket lists show a "Group ticket, admits N" badge and the names of the other people. Staff can change the name of any person of the group.
  - Cancelling, refunding or confirming the payment of a group ticket applies to the whole group, and the dialogs say so.
  - At check-in, a price entered on a group ticket is the group total.
  - Group tiers are not offered at the box office or as series pass tiers.
  - The tier form says that only the buyer is checked against the event's requirements and questionnaire.

### Fixed
- The "Sign up" link in the header and the mobile menu keeps the page you are on, including its tracking tags, so a new buyer who signs up returns to the event with the tags and the ticket purchase is attributed correctly. (#1489)

## [2.55.0] - 2026-12-16

### Fixed
- When the internal API URL is configured, every server-side request to the backend now uses the internal API route and sends the visitor's address, so rate limits, location-based results and logs apply to the visitor, not to the web server. Before, some account, organization admin and questionnaire pages did not. (#1498)
- You stay signed in when the session cannot be renewed for a moment, for example when a phone or laptop wakes up before its network is back. Revel tries again, and at once when the page is visible again or the network returns. A sign-in made by confirming your email address now also stays active for 30 days, like a "Remember me" sign-in. (#1496)

## [2.54.0] - 2026-12-15

### Added
- The event page has an "On this page" list of links to the schedule, FAQ, resources, your ticket and the ticket tiers. On desktop it is in the side column. On mobile it is a row of buttons under the action card. (#1493)
- Single sign-on now works on an organization's own domain, with a confirm step on the main Revel site. (#1478)
  - The provider buttons show on the organization domain's login and sign-up pages.
  - After the provider, you confirm on the main Revel site which website you sign in to, and you return to that website signed in.
- Actions that need a sign-in on the main Revel site now say so when you try them on an organization's own domain. (#1478)

### Changed
- On the event page, the ticket section is now the last block of the main column, after the schedule, FAQ and resources. (#1493)
- Updated production and development dependencies to their latest minor and patch versions. (#1482, #1483)

### Fixed
- Text resources on event and organization pages now show formatted text, and a Read button opens the full text in a dialog. (#1491)

### Deployment
- Deploy after backend v3.18.0 (SSO on custom domains needs it).

## [2.53.1] - 2026-12-14

### Fixed
- A public event or organization page that cannot load for a reason other than "not found" now shows an error with the real status. Before, it said "Event not found" or "Organization not found". (#1467)
- After you move from one public event or organization page to another, the whole page shows the new one. Before, the header, tickets and other parts could stay on the first page. (#1468)

## [2.53.0] - 2026-12-13

### Added
- When an organization is less visible than an event needs, publishing now asks how visible the organization should become, and applies the choice with the publish. This covers the event editor, the events list, series occurrences, recurring series and template edits. Organizers without permission to change the organization see who can do it. Organization settings and the setup card explain the minimum when live events need a more visible organization. (#1470)

## [2.52.0] - 2026-12-13

### Added
- FAQ for events, event series and organizations: organizers add questions and Markdown answers, and change their order with Move up and Move down. Visitors see them as expandable questions on the public pages. The event page also shows the series FAQ and the organization's "General questions". (#1434)

### Fixed
- German: "Stadtort" is now "Standort" in the city filter text. (#1433)
- Calendar week view: a long event title stays inside its card. (#1433)
- Notifications dropdown: the last entry is no longer cut off. (#1433)
- Calendar export: the event description is plain text with line breaks, and keeps link addresses. (#1435)
- Pausing or resuming a linked ticket now holds the Publish button until it finishes. (#1465)
- Notification "Membership joined" has its own label in all languages. (#1465)

## [2.51.0] - 2026-12-12

### Added
- Organization settings have a "Require a complete profile to join" option, off by default. (#1455)
- When an organization asks for a complete profile, the join, apply, subscribe and invite-link steps show the missing profile details and a link to the profile page, which brings you back afterwards. (#1455)
- An invite link that cannot be used at sign-in because your profile is incomplete now shows a message instead of nothing. (#1455)

### Changed
- When the approval of your membership questionnaire answers will make you a member, the confirmation says so, and no further Join step is shown. (#1450)
- The membership page checks again for a few minutes while your questionnaire answers are under review, so a join shows without a reload. (#1450)

### Fixed
- The event editor no longer overwrites changes saved elsewhere: it shows a reload notice and keeps your edits. A refused tag, resource or image step shows its reason, a saved image is not uploaded again, and a draft has Preview and Publish on the Listings tab too. (#1400, #1415, #1416)
- Turning bot protection on takes effect in the app within seconds instead of up to five minutes. (#1458)

## [2.50.1] - 2026-12-11

### Fixed
- Event and membership questionnaires show the bot check before the submit button when bot protection is on, send its token with the final submit, and show the server's message when a submit fails. (#1447)
- The questionnaire editor works on a phone. The add-question buttons wrap, section and question cards use the full screen width, the reorder arrows sit in the card header, answer options keep a wide text field, and the formatting toolbar scrolls in one row. (#1448)
- The seat map limits seats per buyer to the lower of the tier and event limits, and a limit of 0 offers no seats. (#1413)
- The series template dialog refuses 0 tickets per user and keeps a stored 0 unless you change it. (#1414)

## [2.50.0] - 2026-12-10

### Changed
- Membership: the join flow says what will happen. When a tier needs no review and no payment, the button says "Join" and the dialog says you become a member right away ("Join now"). When the organization reviews applications, it says "Apply to join" and "Send application". A tier with a questionnaire lists the steps first. After a questionnaire that needs no review, "Join {organization} now" joins right on that page. Admins see renamed settings ("Let people join or apply", "Review applications before people become members"), a one-sentence summary of what happens when someone joins in the settings and the tier form, and a note on the Requests tab. (#1437)

### Fixed
- Markdown editor and text previews keep what was typed: bold or italic text that ends in punctuation before a letter keeps its formatting after a reload, a typed `<` before a web address stays plain text, stored `&lt;...&gt;` text loads as `<...>`, and search, social, RSS and staff-note previews keep text such as `a < b > c` and no longer show Markdown backslashes. (#1423, #1424, #1425, #1412, #1422)
- Notifications: the notification type filter has an accessible name again ("Notification type"), so screen readers announce it. (#1439)

## [2.49.0] - 2026-12-09

### Added
- Profile: when an event that needs a complete profile sends a person to their profile, the page asks for a clear, recent photo of themselves as the profile picture, not a pet, a flower or a logo. The hint is tied to the upload control for screen readers. Other visits to the profile page do not change. (#1427)

## [2.48.0] - 2026-12-09

### Added
- Event editor: Preview and "Publish event" now sit in the sticky sidebar next to Save and Save & Exit. On smaller screens they are in a second row of the bottom action bar. A draft now has one Publish button: the bar above the editor and the Publish button in the page header are gone. (#1407, #1408)
- Event editor: an "Add resource" button in the resources section opens the resource form with the event already selected. The new resource is attached to the event. The file field of the resource form also accepts a dropped file. (#1402)
- Event editor: the name of an assigned questionnaire is a link to its admin page, which opens in a new tab. (#1406)

### Fixed
- Staff note: the collapsed preview shows the note as typed. A typed `&amp;` no longer shows as `&`. (#1418)
- Header: on a 320 px screen the signed-in header no longer makes the page scroll sideways. The header has smaller side padding, a smaller logo and smaller gaps on narrow screens. (#1331, #576)
- Event editor: "Max Tickets Per User" accepts an empty value as "no limit". It no longer changes back to 1. A ticket tier left empty has no tier limit. Below the event field, the tiers with their own limit are named, because the lower limit applies. (#1410)
- Event editor: when the server refuses a save, the editor shows the server's reason, for example why the event type or series cannot change. Before, it showed only "Failed to save event details". (#1342)
- Event editor: the hint below "Maximum Attendees" shows the limit when one is set. It no longer says "Unlimited capacity". (#1404)
- Event editor schedule: after "Add session", keyboard focus moves to the title of the new session. (#1401)
- Markdown editor: `&`, `>` and a `<` that cannot start an HTML tag (for example `<3` or `a < b`) are saved as you type them. Before, they were saved as `&amp;`, `&gt;` and `&lt;`, so descriptions read through the API showed `&amp;`. In text that looks like an HTML tag (for example `<laptop>`), the `<` and `>` are still saved as `&lt;` and `&gt;`. A `>` at the start of a line is saved as `\>`. Text that contains `&amp;` now shows as `&amp;` in the editor and keeps it when you save. Pages show the same text as before. One exception is text typed as an HTML entity: a typed `&copy;` is now saved as typed, so the page shows ©. (#1421)

### Deployment
- Requires backend 3.11.0 or later (`revel.backend` is `>=3.11.0 <4.0.0`). The Markdown editor fix relies on the backend storing Markdown as typed. After the deploy, run the backend `resanitize_markdown --decode-entities` data fix (revel-backend#1772).

## [2.47.0] - 2026-12-08

### Added
- Organization webhooks: after an ownership transfer, a destination can wait for the new owner's review. The card shows a notice. Staff can still disable or delete the destination, but only the owner can enable, test or edit it. (#1378)

### Fixed
- The shared checkbox stays square in every theme. They no longer look like round radio buttons. (#1381)
- Organization blacklist on phones: the Verified and Verification requests tabs no longer widen the page when an email or message is long. The text wraps. (#1383)
- Ownership transfer: after you start or cancel a transfer, keyboard focus moves to the result message. After you accept or decline an offer, or confirm or cancel from an emailed link, focus moves to the result title. When a recipient cancels a transfer, the result is read out once, not twice. Before, focus fell back to the top of the page. (#1382)
- Integrations sync report: a ticket paused because its price is below the online minimum now shows a translated explanation and tells you to raise the price. (#1377)

### Changed
- Docs: the deployment, image-upload, i18n, error-handling and PWA runbooks, the agent docs and the E2E docs now match the code.

## [2.46.0] - 2026-12-06

### Added
- Organization admin: the owner can transfer the organization to another person from a new "Transfer ownership" page under Settings. The owner gives the new owner's email address, chooses to stay as staff or leave, and signs in again with the password and, when two-factor authentication is on, the two-factor code. The page shows each step of an open transfer and lets the owner cancel it. The new owner opens the offer from an email link, sees what stays with the organization, and accepts or declines it. A new "Ownership transfers" page in the account area lists the transfers offered to the user. All of this appears only when the platform turns the feature on. (#1374)
- Account privacy page: a switch lets users object to organizations receiving their name in webhook messages, with a link to the privacy policy. The switch appears only when organization webhooks are enabled on the platform. (#1371)
- Integrations: connecting a platform while the organization finishes an ownership change shows a clear "try again in a few minutes" message. (#1374)

### Fixed
- Membership page: after you join a tier, the "You're in!" confirmation stays open until you close it. It sometimes closed by itself while the page refreshed.
- Organization blacklist on phones: an entry with a long email no longer makes the page wider than the screen. Long names, emails and Telegram handles wrap onto the next line, and the "Add to Blacklist" dialog fits the screen again.

## [2.45.0] - 2026-12-06

### Added
- Organization admin: a new Webhooks page sends organization notifications to Discord, Slack or Pushover. Admins with the new "Manage webhooks" permission can add, edit, test, turn on or off and delete destinations. They pick the events and an optional daily or weekly summary. Saved credentials are never shown again. The page appears only when the platform turns the feature on. (#1353)

### Fixed
- Event editor, event wizard and recurring wizard: clearing the venue also clears the address and the city that came from it. They no longer stay as the event's own custom address. (#1269)
- Event editor: the Maps section can be closed while map data exists. It opens by itself only when the data first appears. (#1270)
- Event page: an event with a venue shows the venue's map only. An old map embed from an earlier custom address no longer covers it. (#1266)
- Error handling: when the backend answers "too many requests" (429), the app answers 429 and keeps `Retry-After`. It no longer counts as a server error in metrics. (#1368)
- Open-ended events: the calendar file (ICS), the search-engine data and the organizer events list show no end time. (#1369)
- Event and venue forms: a malformed map embed is refused on save, with a clear message. (#1367)

### Changed
- CI: each release image is also tagged with the plain version (`revel-frontend:2.45.0`), like the backend image. The `v2.45.0` tag stays. (#1364)
- Deploy: each image carries a label with the backend versions it works with (`>=3.7.0 <4.0.0`), checked in CI, so a deploy can refuse an incompatible pair. (#1372)

### Security
- Bump dependencies with security fixes (svelte, undici). (#1376)

## [2.44.1] - 2026-12-04

### Changed
- German: the app uses one word for each role. Staff is „Team“ and Owner is „Inhaber*in“ in every badge, tab, heading and filter. The blocklist is „Sperrliste“ everywhere. (#1103, #1195)
- Series recurrence summaries use one sentence pattern in every language: "Every month on day 15" (was "The 15th of every month") and "Every month on the second Tuesday". (#1195)

### Fixed
- Translations: these texts now follow the UI language in all six languages (#1104, #1195, #1323, #1328):
  - the "Show results" button of the mobile event filters;
  - the admin ticket tier card (price type, remaining tickets, payment method, who can buy, the names of its buttons for screen readers);
  - the recurrence summary of a series ("Every Thursday", weekday names);
  - "Free RSVP" on event cards;
  - relative times such as "3 days ago" on invitation, staff, blocklist and verification cards;
  - the staff card (permission count, button names for screen readers);
  - the pronoun suggestions in the profile;
  - the character counter of the questionnaire review comment.
- Ticket tier form: a membership-tier error shows a field name, not the raw key `restricted_to_tiers`. (#1316)
- Ticket check-in: a failed scan tells staff the reason in their language: the ticket or code is not valid for this event, the session has expired, or the account has no permission. (#1319)
- Mobile menu: when the screen turns or grows past the breakpoint while the menu is open, keyboard focus goes to the main content, not to the page itself. (#1321)

## [2.44.0] - 2026-12-02

### Added
- Account protection (#1355):
  - Turning two-factor authentication on or off in the security settings asks for your password. The page explains why a two-factor lock is active and when it ends.
  - After you sign in through an identity provider, verify your email address, or confirm an email change, an account with two-factor authentication asks for its code before the session starts.
  - New page `/account/email-change-revert`, opened from the link in the message that goes to your old address. A button restores the old email address. The page never acts on load. After the restore, it explains that all devices and connected apps are signed out, that a link to set a new password was sent to the restored address, and that Telegram was disconnected and can be connected again after sign in.
  - While an admin impersonates a user, actions that the session may not do (connected apps, OAuth consent, Telegram, linked sign-in methods, referral payouts, account deletion) show one clear message instead of a generic error.

### Changed
- Account deletion: when a recent email change can still be undone, the deletion request and the confirmation page show the reason from the backend.

## [2.43.0] - 2026-11-30

**Deployment notes:** Deploy after backend 3.3.0. The pass warnings are safe on any backend version (they stay silent without the new fields), but the hidden-organization series sentence describes backend 3.3.0 behaviour. Production runs backend 3.3.1, which meets this.

### Added
- Even more setting warnings for organizers (#1314):
  - Event editor: a members-only event in an organization that does not accept membership requests, so non-members see no way to join.
  - Series passes: a covered event that is not open (nobody can buy the pass), a pass that covers a private, members-only or staff-only event, and old pass links that skip today's access rules. The pass form explains that sales stop when fewer than two covered events remain.

### Changed
- Setting warnings: cancelled covered events no longer count as remaining events of a series pass. The hidden-organization warning counts visitor-visible events exactly when the first page has none, and its series sentence says that the series page now opens for visitors, but the series stays out of lists and search and its passes stay hidden. (#1314)

### Fixed
- Ticket scanner (#1317, #1318, #1320):
  - A failed series-pass or member-card scan keeps the scanner open and the camera resumes. The scanner closes only after a success. A failed check-in shows one message, not two.
  - Closing the scanner while a ticket lookup runs no longer opens the confirm dialog when the lookup ends.
  - In continuous mode (Verify members), a card that stays in front of the camera after a success is not handled a second time.
- Browse Events: changing or clearing a filter in calendar view keeps the calendar open on the same period. A search typed just before a switch to calendar view no longer flips the page back to the list. Calendar navigation keeps campaign tags. The desktop filter column no longer hides its lower sections on short screens. (#1322, #1281)

## [2.42.0] - 2026-11-28

**Deployment notes:** Safe with backend 3.1.0 (production), 3.2.0, 3.2.1 and 3.3.0. No deploy order is needed. The API contract is the same for all four. The admin warnings need no field from backend PR #1636, which is not released yet.

### Added
- The event editor and the ticketing tab show warnings for settings that are allowed but probably unwanted. Examples: a public private event that does not accept invitation requests, an open waitlist without a capacity limit, deadlines after the event end, an open ticketed event with no tier on sale, an online tier without a connected Stripe account, and an offline tier without payment instructions. Each warning says what attendees experience, and most link to the field that fixes it. Warnings never block a save. Amber warnings always show; blue info hints can be dismissed in this browser. (#1314)
- More setting warnings for organizers (#1314):
  - Organization settings and the admin overview: a hidden organization with upcoming events that visitors can see, membership requests that visitors cannot reach, and (on settings and the custom-domain page) a custom domain on a hidden organization.
  - Series passes: a public pass of a hidden organization, a sales window that ends before it starts or opens too late, fewer than two upcoming events, online payment without Stripe, and prices that the discount or the single tickets undercut.
  - Questionnaires: an admission questionnaire that events use but that is not published (nobody is screened), and an unpublished membership questionnaire that applicants still fill in. Both offer a Publish button.
  - The event waitlist page: an open waitlist without a capacity limit.
  - Discount codes: a code whose scope has only free or pay-what-you-want tiers, or no tier in the code currency.
  - Polls: public results that are never shown, and a public poll in a hidden organization, which everyone can see (and vote in).

### Changed
- The "max attendees exceeds venue capacity" hint in the event editor is now one of these warnings. (#1314)

### Fixed
- A setting warning that goes away within 50 ms of appearing is no longer announced by screen readers. (#1336)
- In Browse Events, calendar view no longer shows the search field, and the filter badge does not count a search. The calendar cannot filter by text yet, so a search had no effect there. A search you typed in list view comes back when you switch to list view again. (#1297)
- When a scanned ticket is not found at check-in, the scanner shows its "Failed to process" error and starts the camera again. Before, it showed "Scan successful" over a stopped camera, and staff had to close and open the scanner again. A failed code that stays in front of the camera is not processed again for 2 seconds after the camera is live again. Stop or Start clears this pause. (#1305)
- The mobile menu moves keyboard focus to its close button when it opens. Tab and Shift+Tab stay inside the menu while it is open, and focus goes back to the menu button when it closes. (#1303)
- Tag filters ignore letter case. A link with `?tags=fun` selects the `Fun` chip, and a click on it removes the filter. Tags that differ only by case in the link count once, and a link with only `#` or spaces in `?tags=` shows the unfiltered list. (#1287)
- The tag inputs for events, event series and organizations ignore letter case and a leading `#`. A tag that is already in the list is not added again. A typed tag that matches a shown suggestion takes the suggestion's spelling. A change in letter case only no longer deletes the saved tag. (#1287)
- The tag search spinner stays visible until the latest search finishes, and an older search result no longer replaces a newer one in organization settings. (#1280)
- Long tags wrap inside their chip, and the check-in date fields fit narrow screens. (#1280)

## [2.41.0] - 2026-11-25

### Added
- The account pages have a shared section navigation: a side column on desktop and a scrollable row on mobile. (#1288)
- Tickets, RSVPs and Invitations use one filter bar with the same layout. (#1290)
- Staff lists show a "Deleted account" badge for a holder who deleted their account but still holds tickets or passes. Series pass holder lists show the kept holder name and email. (#1307)
- The notification list has labels for "Refund failed" and "Your refund failed". (#1307)
- A new notification tells you when an organization links its member register entry to your account after you verify your email. It opens the organization page. (#1307)
- Staff can blacklist a holder who deleted their account, by the email kept on the ticket. (#1307)
- When you approve a membership request from someone who is already an active member, the message explains why you cannot approve it. (#1307)

### Changed
- The organization admin breadcrumb shows the current section. Admin pages use one header style, with the organization name above a short title. Create buttons read "New event", "New venue" and so on. (#1291)
- On admin event cards, Invitations and Waitlist are in the card menu, so the action buttons fit on one row. (#1291)
- On Verify members, the camera starts only when you select "Scan with camera". Manual card-code entry is available from the start, and a blocked camera shows a neutral hint. (#1292)
- On the membership page, only the owner does not see "Join". Staff see the same buttons as other visitors, and the member rules apply only if they are active members. An active member sees "Your current tier" on the free plans of their own tier, with a link to My Memberships, and no "Join". On the paid plans of their own tier, they see "Your current tier" and "Subscribe". On other tiers, free plans show no "Join" and paid plans keep their button. Paused and banned members see a note. A single tier uses the full width. (#1293)
- `/account` opens the profile page. Before, it showed "Page not found". (#1288)
- All account pages use the same width. My Invoices has the same header as the other account pages. (#1288)
- Profile visibility is set on the Settings page only. The profile page links there. (#1288)
- The error page shows the site header and footer. (#1288)
- The dashboard pages have the same name in the navigation and in their title: My Tickets, My Passes, My RSVPs, My Invitations. (#1290)
- When you are signed in, the header shows the menu button up to 1280 px wide, so the navigation never wraps onto two lines. (#1290)
- Hover, focus and selected states use a soft neutral tint instead of the brand red, so they no longer look like errors. The red stays for the heart (Follow) and other brand accents. An organization's custom accent colour now sets this heart colour. (#1282)
- On event and organization pages, the header, the title band, the content and the footer share one left edge. (#1294)
- The event page shows date, location and capacity once, in the summary card. The summary also shows the end time and held seats. (#1294)
- The event description column is wider. (#1294)
- The organization page shows the logo, name and location in its colour band. (#1294)
- In the calendar, times show in the event's own timezone, as in the list. A zone label shows when the event's zone is different from yours. (#1284)
- In calendar view, the "Include past events" and Sort Order controls are hidden, because they do not apply to the calendar. (#1284)
- Toasts show at the top center, below the site header, so they do not cover the header menus. (#1289)
- The date in the event page header is plain text. Use "Add to Calendar" in the sidebar to download the event. (#1289)
- Event dates show the year when the event is not in the current year. (#1285)
- The organization page shows upcoming events, soonest first, by default. (#1285)
- Admin Manage Events lists upcoming events soonest first and past events newest first. (#1285)
- The tag filter shows the most used tags first, with "Show more" for the rest. Selected tags always stay visible. (#1287)
- The account deletion pages say that tickets and passes for upcoming events stay valid and keep your name and email as the holder. Tickets for events that ended recently stay for up to 120 days. (#1307)
- When an offline ticket payment confirm or revert fails because of the network or the server, the dialog stays open with the typed amount, so you can try again. (#1307)

### Fixed
- When you confirm or revert an offline ticket payment and the ticket changed in the meantime, the message from the server shows and the list refreshes. (#1307)
- When you blacklist a staff member as a non-owner, or make a blacklisted person staff, the message from the server shows instead of a generic error. (#1307)
- On a short phone screen, the account deletion and file deletion dialogs scroll, so their buttons stay reachable. (#1307)
- The Settings page no longer says "You must be logged in" while it restores your session after a page load. (#1288)
- The calendar popup shows the event description as plain text. Before, it showed Markdown symbols and codes such as `&amp;`. (#1283)
- The calendar popup shows the end date of events that last more than one day. (#1283)
- Event names in the month view show in full when you hover over them. Hovering a day keeps its text readable. (#1284, #1282)
- "+N more" on event, organization and series cards now opens a list of the remaining tags. (#1287)
- Search fields show one clear button. Before, Chrome added a second one. (#1286)
- The notifications menu shows more notifications at a time, with one scroll area. (#1289)
- Long email addresses in the user menu no longer break in the middle. (#1289)
- My Tickets and My RSVPs show "Try adjusting your filters" only when a filter is on. (#1290)
- On My Invitations, the "Status" label without options is gone. (#1290)
- The full date shows on RSVP cards. (#1290)
- The location filter on the organizations page says "Filter organizations by city". (#1290)
- The page header no longer moves sideways between short pages and pages that scroll. (#1290)
- Resource file cards show only the file name. Before, they showed the signed link parameters. (#1291)
- Series cards without a description or tags no longer show an empty divider. (#1294)
- Event and series cards in the same row have the same height. (#1294)

## [2.40.1] - 2026-11-22

### Fixed
- In the event form, the tag suggestions show in full below the tag field. Before, the next section hid them. After Escape, the suggestions stay closed. (#1279)
- On the events and organizations pages, the location filter shows the selected city. Before, it showed an empty search field while the filter was on. (#1279)
- The sort order no longer counts as an active filter on the events and organizations pages. "Clear all" keeps the sort order and the page size. (#1279)
- When a link has a city that does not exist, the location filter shows "Unknown city" at once. When the app cannot load the city, the filter says so. (#1279)
- When no events or organizations match the filters, the page offers "Clear filters" for all filter types, not only search, city and tags. (#1279)
- The filter column stays below the site header when you scroll. (#1279)
- On the events and organizations pages, the "Distance Sorting" help text shows above the results. Before, the results covered it. (#1279)

### Security
- The build tool (Vite) is updated to 8.3.7, following a Vite security advisory. (#1263)

## [2.40.0] - 2026-11-20

### Added
- Organizers can create calendar-aligned membership plans, where all members renew on the same date. Plan cards show the price of the first period. (#1258)
- Staff invite an existing account to become a member. The account joins after it accepts. Staff can resend or withdraw pending invitations on the People page. (#1259)
- The login page tells people when they must verify their email address first, and lets them send the verification email again. (#1256)
- The login and account security pages show a clear message, with the waiting time, when two-factor verification is paused. (#1268)

### Changed
- Admin lists show the name and email that staff entered for people who have not yet interacted with the organization, with a "Profile not shared" badge. (#1260)
- The event form says that the address of a selected venue is public, and offers a custom address instead. (#1261)

### Fixed
- After a wrong two-factor code at login, the page goes back to the password step with a clear message. (#1268, #1264)
- On narrow screens, the questionnaire form buttons stay inside their card. (#1273)
- When an invitation link grants an invitation, the event page offers to claim it before any other step, so the link's waivers apply. After the claim, the page shows the next step. (#1275)
- When an invitation link no longer works, the join page links to the event, and a signed-out visitor can sign in to see their invitation. (#1277)

## [2.39.1] - 2026-11-17

### Changed
- The organization invite-link dialog and link cards now say "link" instead of "token" (for example **Create Invitation Link** and **Share link**), in all six languages.

### Fixed
- The **Invite links** tab under Members now has a **Create invite link** button. Before, the only way to create one was People → Add person.

## [2.39.0] - 2026-11-17

### Added
- **Offline-paid memberships**: tiers whose plans are paid by bank transfer or cash can now be joined or applied for in the app. Before, these plans only said "Managed manually by the organization".
  - If the tier doesn't need staff approval, people click **Join** after the membership questionnaire. If it does, they **Apply** and staff approve.
  - Either way the person is held as "awaiting payment" and sees how to pay, how much, and by when (30 days) in the join dialog and on `/account/memberships`. They can withdraw the request. The membership starts when staff record the first payment.
  - Organizers can write payment instructions on each offline plan, with an organization-wide default in Settings. A warning appears when neither is set.
  - Staff see the chosen plan and price on each application, and approving a paid application asks for confirmation. The dashboard shows how many people are awaiting their first payment, Members → People has an "Awaiting first payment" section with **Record payment**, and Subscriptions can be filtered by payment method.
  - People awaiting payment can only be cancelled or banned by staff; they become active by recording their payment.
  - Recording a payment that differs from the plan price shows a warning.
- Active members on an offline plan can see how to pay their renewal on `/account/memberships`.

### Changed
- After filling in a membership questionnaire you return to the membership tiers (the tier you came from), not the organization's home page.

### Fixed
- Resource cards no longer overflow the screen on mobile when a file name or link is long.

## [2.38.0] - 2026-11-16

### Security
- **Bot protection on guest flows**: guest RSVP and guest ticket checkout now ask for a Cloudflare Turnstile check before submitting. Logged-in visitors don't see it, and resuming a held reservation doesn't need a new check.
- Updated SvelteKit, its Node adapter, `undici` and `devalue` to fix published advisories, including requests that could crash the server.

## [2.37.0] - 2026-11-14

### Added
- Organizations can now be set to **Unlisted** in their settings. Anyone with the link can open the organization profile, but it doesn't appear in search or browse. Events keep their own visibility.

### Changed
- Profiles of organizations that aren't public (unlisted, members-only, staff-only) are now kept out of search engines, and a custom domain's sitemap no longer lists the profile of a non-public organization.

## [2.36.0] - 2026-11-11

### Added
- **Members area**: the organization admin now has one Members area with People, Applications, Tiers, Subscriptions, Payments, Staff and Invite links tabs. The old `/members/register` URL redirects there.
  - People is the member register: every member with or without an account, with filters, a "Current" view of who is a member right now, a members-on-a-date view in the organization's timezone, and an Excel export. Owners can delete entries.
  - A "Needs attention" strip surfaces possible duplicates and open applications. Duplicates can be merged (the surviving entry keeps its own start date), unlinked, or approved and linked in one step.
  - Clicking a person opens a sheet with their membership, all their periods (merged ones included), the staff note, and linking or unlinking their account.
  - **Add by account**: add someone who already has a verified Revel account as a member by entering their email.
  - **Invites**: invite or re-invite register entries without an account, one at a time or in bulk. Invitees claim their entry on a new page that asks them to confirm before linking it to their account.
- **Membership subscriptions and payments from the person sheet**: manage a member's subscription or add one, and change their plan on offline and free plans. While a subscription is running, the member's tier follows the plan. Recorded payments can be backdated, edited and voided with a reason; voided payments are hidden unless you include them.
- **Day memberships**: a ticket tier can grant a membership for the day of the event, and a one-click event preset sets this up for clubs. Door scanning shows the membership, and the staff ticket list marks day members and can filter by them.
- **Non-members ticket tiers**: a tier can be limited to people who are not members of chosen tiers. At checkout, members get a clear refusal with a way to choose another tier.
- **Private organizer notes** on members and attendees. The door scanner shows a "Staff note" before check-in, and long notes collapse with a preview.
- **Series-pass questionnaires**: when a series pass requires a questionnaire, buyers answer it before paying.
- A guide for registered associations (Vereine) on running their membership in Revel.

### Changed
- The whole interface is now translated into all six languages, including error messages produced on the server, page titles, the descriptions shown when a page is shared, notification type names, waitlist durations, currency names and default questionnaire section names. Pages now always render in the language you chose, also when many people use the site at the same time.
- Expired and invalid links (email verification, password reset, account deletion, email change, contact-email verification, unsubscribe) now say whether the link expired or is invalid, and offer a way to request a new one where there is one.
- Confirming an email change explains, in your language, when the new address is already taken or when a password reset cancelled the change, and links back to your security settings to start over.
- Confirm prompts throughout the app use the app's own dialog instead of the browser's.
- Sign-in links (ticket tiers, the venue overview, guest RSVP, polls and the header) bring you back to the page you were on after logging in.
- The "Skip to content" link is now the first thing the Tab key reaches on every page, ahead of any banner.

### Fixed
- Confirming an account deletion, resetting a password or requesting a data export no longer reports success when the request actually failed (for example because the link had expired). Accounts with unpaid referral payouts can now confirm the deletion after acknowledging that those payouts are forfeited.
- Brief network or server hiccups right after your session refreshes no longer log you out, and reloading during a token refresh keeps you signed in. Logging out now also ends the session on the server.
- Refunding a payment that was voided now explains why the refund was refused.

## [2.35.0] - 2026-11-05

### Added
- The frontend Docker image (`ghcr.io/letsrevel/revel-frontend`) is now published for both `linux/amd64` and `linux/arm64`, so self-hosted Revel runs on ARM servers such as Raspberry Pi, Ampere or AWS Graviton. `docker compose pull` picks the right one automatically.

## [2.34.1] - 2026-11-05

### Fixed
- Each status sentence on a membership tier card, for example "Your questionnaire wasn't approved.", now appears once instead of being repeated under every plan and next to the join button.

## [2.34.0] - 2026-11-04

### Added
- **Back to the event after joining**: on a members-only event, "Join Organization" now opens the organization's membership page and remembers the event (#1155, closes #1154).
  - After you submit a membership questionnaire that goes to review, you land back on the event.
  - After you apply to join, the confirmation offers a "Back to the event" button.
  - The way back survives logging in partway through.
- A members-only event now shows when your membership is pending, instead of offering "Join Organization" again. It says either "Questionnaire under review" (with a link to the organization's membership page) or "Application pending" (with a link to track your application).

### Changed
- On an organization's membership page, a membership questionnaire waiting for review now reads "Questionnaire under review" instead of "Application pending". The "Track your application" link no longer appears in that state, since no application exists yet.
- The membership settings for organizations and tiers now say how questionnaires and manual approval combine. An evaluated questionnaire's answers must be approved (by AI or your team, depending on its evaluation mode). Manual approval is a separate staff sign-off on top of that: with both on, applicants pass the questionnaire and are then approved.

## [2.33.0] - 2026-11-02

### Changed
- RSVP-only events no longer sell tickets, so the list of ticket tiers that still charge VAT (small-business section of billing settings) only shows tiers of ticketed events. Each one links to that event's ticket settings. The inline "Remove this tier's VAT rate" action for RSVP-only events is gone (#1151).

### Removed
- The "requires ticket" toggle in the event template editor. Whether an event uses tickets or RSVPs is set when it is created and can't be changed later (#1151).

## [2.32.0] - 2026-11-01

### Added
- On the account billing page, a saved VAT ID that isn't validated yet has a "Validate again" button, so you can retry without removing and re-entering it (#1149).

### Fixed
- Saving a VAT ID while VIES is unavailable now says what actually happened (#1149, closes #1146):
  - saved, with validation retried automatically (organizations);
  - saved but not validated yet, try again later;
  - not saved, with the reason from the server. This happens for organizations under a small-business scheme, and your typed VAT ID stays in the field.
- After a VAT ID is refused as invalid on the account billing page, the status and VAT country update right away, so the next save doesn't resend the old country.
- A VAT ID you edit while a check is still running isn't replaced when the check finishes.

## [2.31.0] - 2026-11-01

### Added
- **Ticket tiers that still charge VAT** are listed in the small-business section while you declare a scheme, with the event, tier and rate, and saving waits until they're at 0% (#1145).
  - Tiers of ticketed events link straight to that event's ticket settings.
  - Tiers of RSVP-only events, which have no ticket editor, get a "Remove this tier's VAT rate" button. The tier then uses your default rate and drops off the list. If the server refuses, the reason shows next to the tier.
  - Rates are shown in your language's number format, for example 7,5 % in German.

### Fixed
- The billing settings page no longer loses unsaved input when it refreshes in the background: a VAT ID you're typing, or an invoicing mode you picked but haven't saved, stays as it is. A failed refresh keeps the page usable and shows a notice instead of an error screen.
- Switching between organizations on the billing page no longer carries over an unsaved VAT ID, invoicing mode or open dialog from the previous organization.
- A refused invoicing-mode change puts the selection back on the saved mode, next to the reason.

## [2.30.0] - 2026-10-31

### Added
- **Small-business (Kleinunternehmer) VAT scheme** in organization billing settings, for organizers who don't charge VAT (#1142).
  - The scheme is offered only when it matches the organization's country: Germany (§ 19 UStG) or Austria (§ 6 Abs. 1 Z 27 UStG). Other countries see why none applies.
  - A Steuernummer field with an example and format check (10, 11 or 13 digits in Germany, 9 in Austria).
  - German organizers are told they still need a VIES-validated USt-IdNr. (VAT ID) for Revel's platform-fee invoices, with a link to the VAT ID section.
  - Declaring the scheme sets the default VAT rate to 0% once you confirm. Removing it lets you set a new default rate in the same save.
  - The statutory exemption note printed on invoices is shown read-only.
  - Everything the scheme still needs is listed before you save, and a refusal from the server stays on the page.
- Attendee invoice details show the seller's tax number and any rounding amount.

### Changed
- The notice listing what's missing before attendee invoicing can be turned on now accounts for the scheme: a VAT ID or the scheme declaration, and in Germany both.
- Under a small-business scheme, the ticket tier VAT rate and the organization's default VAT rate are locked at 0%.
- Removing a VAT ID now shows the server's reason when it's refused, for example while attendee invoicing is still on.

## [2.29.1] - 2026-10-31

### Changed
- **Logging out takes a deliberate click.** Opening `/logout` directly, for example from an old bookmark or a link on another site, now shows a "Log out of {brand}?" page with Log out and Cancel buttons instead of signing you out on the spot. The user menu and the OAuth consent page's "Switch account" button work as before.

### Fixed
- Clicking Log out while the app was still refreshing your session in the background could leave you signed in. Logout now waits for that refresh to finish.

### Security
- Other sites can no longer sign you out by linking to `/logout`: only a form submitted from Revel itself logs you out.
- External resource links and files, Stripe dashboard links, invoice downloads and poll voter links open in a new tab that can't redirect the Revel tab you came from.
- The access token is no longer embedded in the page HTML on the questionnaire builder and create-organization pages.
- White-label pages can no longer be slowed to a crawl by submitting a form with a huge run of whitespace.
- The RSS feed escapes organizer text, so event names and descriptions can't inject markup or break the feed.
- Invitation and referral cookies are now only sent over HTTPS.
- Invitation tokens no longer appear in server logs.
- The build pins the exact versions of the translation tooling plugins it downloads, instead of always fetching the latest release.

## [2.29.0] - 2026-10-30

### Added
- **Structured billing addresses** for EN 16931 e-invoices, replacing the single free-text address field. The new fields are street, address line 2, postal code, city, region and a country picker in your language.
  - Organization billing settings use the structured address. A notice lists what's still missing before attendee invoicing can be turned on.
  - At checkout, business buyers (anyone who enters a VAT ID) fill in street, postal code, city and country, and the country is prefilled from the VAT ID. Consumers still don't need an address.
  - Your account's billing profile and the organizer's draft attendee invoice editor use the same fields.
  - Older text-only addresses keep working, with a prompt to re-enter them in the new format.
- **VAT exemption reason** for 0% VAT.
  - Ticket tiers whose effective rate is 0% get a reason field, citing the legal provision. It's required when attendee invoicing is on, the tier is sold online, and the organization has no default reason.
  - Organization billing settings take a default reason, which those tiers inherit.
- Attendee invoice details show the VAT exemption notes, the supply date or period, and the payment method with the card's last four digits.
- `/llms.txt`, a plain-text summary of Revel for AI assistants. It's not served on white-label domains.

### Changed
- `robots.txt` now lets AI search assistants in like search engines. AI training crawlers are kept off event, series and organization pages.
- The VAT country selector in billing settings is now labelled "VAT country", so it can't be confused with the billing address country.

## [2.28.0] - 2026-10-28

### Added
- **Publish and share prompt in the event editor**: drafts show "Saved. Ready to go live?" with a Publish button and a preview link. Right after publishing, the editor offers the event link to copy plus WhatsApp, Telegram and email share links.
- **Connect Stripe from the paid-tier form**: choosing "Online (Stripe)" no longer hits a dead end.
  - Owners can connect Stripe from the form and come back to the event's Ticketing tab with the tier they were building restored. They can also switch to taking payment at the door.
  - If Stripe is connected but tax details are missing, the form links to billing.
  - Staff are asked to contact the organization owner.

### Changed
- The Stripe connect dialog is easier to use with a keyboard and screen reader. Focus moves into it, stays inside it and returns afterwards. Escape closes it, and the close button is larger.
- Hiding the setup card on the admin dashboard is remembered without the card flashing on page load, and the hidden notice goes away once your first event is published.
- The footer cookie notice now reads "We only use technical cookies. No tracking or analytics."

## [2.27.0] - 2026-10-27

### Added
- **Organization launchpad**: right after creating an organization, owners land on `/org/[slug]/admin/welcome` instead of the settings page.
  - "Create your first event" and "Get paid for tickets" (Stripe) are shown side by side, with the event as the first step.
  - A notice explains that a new organization page is visible only to you and your staff, with one-click "Make page public" and Undo.
  - After Stripe onboarding, owners come back to the launchpad with a confirmation. An expired Stripe link offers to pick up where they left off.
- **Setup card on the admin dashboard**: owners see their progress through five steps (organization created, page visibility, first event, first event published, ready for online payments). The card can be hidden, and it disappears once the first event is published.
- After connecting Stripe, organizations that are missing their billing name, address or VAT country are prompted to add tax details for online payments. Free events and pay-at-the-door tickets don't need them, and nothing is blocked.
- The settings page shows a "Continue setup" link after returning from Stripe when setup isn't finished.

### Changed
- Creating an organization now asks only for a name and contact email; city, address and description are optional and tucked away. The form previews your public page address as you type and replaces the confirmation dialog with an inline note that the name can't be changed later.

## [2.26.4] - 2026-10-26

### Changed
- Membership badges on the event tickets and attendees lists show just the tier name (for example "General membership" instead of "General membership Member"); members without a tier still show "Member".
- Links in the site-wide announcement banner are now clickable and open in a new tab.
- The announcement banner's "Scheduled" and "Until" times follow the app language instead of always using English month names.

### Fixed
- On the event tickets list, a ticket whose holder name differs from the buyer's now shows the buyer's membership badge next to "Purchased by…", so it is clear why "Make member" isn't offered for a buyer who is already a member.
- Profile pictures no longer get squashed into ovals next to long text, such as an email address on the mobile tickets list.
- Long links in the announcement banner wrap on small screens instead of running off the edge.

## [2.26.3] - 2026-10-26

### Changed
- New free ticket tiers start with "Allow attendees to cancel their tickets" switched on. The default follows the payment method until the organizer touches the toggle, so paid tiers still start with it off.
- Cancelling a free ticket no longer talks about refunds: the dialog explains that the spot is released for someone else and shows only the cancellation deadline, if one is set.

### Fixed
- Organizers can now let attendees cancel free tickets. The tier form shows the cancellation toggle and deadline for free tiers (only the refund policy stays hidden), so free tickets no longer stay stuck counting toward attendance.

## [2.26.2] - 2026-10-26

### Fixed
- The eligibility card on event pages is now fully translated: the step messages (for example "Complete the required questionnaire to attend"), the action buttons (such as "Complete Profile") and the questionnaire counts no longer show up in English when the app is set to another language
- An unlisted event's visibility now shows a translated label instead of the raw value "unlisted"

## [2.26.1] - 2026-10-25

### Fixed
- When an event asks for a name on every ticket and you're getting just one, the name field in checkout is now filled in with your name (your profile name, or the name you typed as a guest); you can still change it
- Invitation links no longer trap you on "Claim Invitation": after claiming, if the event still needs something from you (for example a profile picture), you now see that step, such as "Complete Profile", instead of being asked to claim again and again

## [2.26.0] - 2026-10-25

### Added
- **Brand film on the landing page**: the "One line" film (1:35, English and German) now has its own panel right after the hero, with a "Watch the film (1:35)" link in the hero that jumps to it
  - Nothing loads until the visitor presses play, and the video streams from Revel's own storage with no third-party player, scripts or cookies
  - German visitors get the German cut; other languages get the English one with a translated note saying so; English and German captions can be turned on in the player
- Event descriptions can be edited full-screen: a toolbar button in the description editor opens a near-full-screen dialog, and the text stays in sync with the form
- The "Part of a series" card on an event page shows the series logo, renders the series description with its formatting, and has a "View series" link

### Changed
- **Event create and edit pages redesigned** in the style of the admin dashboard
  - The page title is the event's name with its status badge, and the Details, Ticketing and Listings tabs sit directly under it instead of halfway down the page
  - Details is split into seven always-open sections (Basics, Date & time, Location, Access, Attendance, On the event page, Extras); visibility and event type are picked from compact tiles, and the logo and cover art sit side by side
  - On wide screens a side rail shows a live summary of the event (date, name, time and place, who can see and attend it), an "On this page" list that tracks your scroll and flags sections with errors, and the only Save buttons, with an unsaved-changes indicator; on smaller screens the summary sits on top, sections become a chip row, and saving is a single sticky bar
  - Creating an event asks RSVP or Tickets up front and shows only the basics, date and access, then opens the new event's edit page at the top; ticketed events end Details with a link to set up tiers and prices
  - A cancelled event's status badge is now translated
- Series and event cover art is shown uncropped at 16:9 over a blurred copy of itself, instead of being cut into a thin band on wide screens; on an event page with a cover, the title, date and location move into the strip below the art
- When the cart is free, the cart bar and the tickets dialog say "Claim" instead of "Buy", matching the checkout

### Fixed
- Logo and cover previews show again when editing a series' settings
- Several controls (language switcher, footer links, calendar buttons, user menu, notifications bell, privacy setting, the film's play button) now have screen-reader names that include their visible text, so voice-control users can activate them by saying what they see

## [2.25.0] - 2026-10-25

### Added
- Ticket tiers warn organizers when their quantity exceeds the event's capacity (the smaller of the attendee limit and the venue capacity): the tier form shows a note under the quantity field, and the admin tier card shows an "Over event capacity" badge that updates live as the capacity or venue changes; saving is never blocked
- Admin tier cards show availability against the event cap when it applies, for example "30 of 40 remaining (event cap)"; appears once the backend is on a release newer than 2.24.0
- Event series settings use the same Markdown editor as events, and series tags autocomplete from existing tags

### Changed
- **Organization admin dashboard**: redesigned around what's coming up next
  - A "Next up" panel highlights the next event (or the one happening right now, including multi-day events) with its date, attendance against capacity, and quick links to check-in, the guest list, editing, and the public page
  - A "Needs attention" list counts pending membership requests, upcoming drafts, and missing billing details for owners, each linking to where it's fixed
  - A compact "Coming up" agenda lists the next events with date, time, venue, and attendance or status
- **Admin navigation sidebar**: the admin tab strip is replaced by a sidebar grouped into Events, People, Content, and Organization; it collapses to an icon rail with tooltips and remembers the choice; on phones the same groups open from a menu button
- Organization owners always see **Custom domain** in the admin; when the feature isn't enabled for their organization, the page explains it's available on request and offers a button to email the Revel team, instead of a "not found" page; the email button appears once the backend (newer than 2.24.0) publishes a support address

### Fixed
- Event series descriptions written in Markdown now render with their formatting on the admin series page and the series embed, and show as clean plain text (no stray `#` or `**`) on series cards, the admin series list, the event page's series link, questionnaire assignment, and search-engine metadata
- The "Past Event" badge on faded past event cards is readable again: only the cover image is dimmed now, not the whole card

## [2.24.0] - 2026-10-24

### Added
- **Custom domains (white-label)**: an organization can serve its public site on its own domain, for example `events.example.org`
  - On the custom domain the organization page is the home page, the header and footer carry its name and logo, its brand colors apply everywhere, and a small "Powered by Revel" footer stays; platform discovery pages and other organizations are not reachable there
  - Attendee flows work end to end on the domain: sign in and sign up, RSVPs, tickets and paid checkout (the Stripe return lands back on the domain), guest seat holds, memberships, and a dashboard and account area scoped to that organization
  - Links to an organization with a custom domain point at it, and old Revel URLs of its pages redirect there; organization admin and platform tools open on Revel, with a hint that signing in there is needed once
  - Page titles, social previews, the web app manifest, favicon, theme color, sitemaps, `robots.txt` and the RSS feed use the organization's identity, and attendee-facing copy says the organization's name instead of "Revel"
  - **Custom domain** settings in the organization admin for owners (when enabled for the organization): connect a hostname, see the DNS records to add with copy buttons and clear "DNS only" guidance for Cloudflare, open the detected DNS provider's settings or help page, follow the live status, check again, or remove the domain
  - Account emails (verification, password reset, email change, account deletion, unsubscribe) stay on Revel and offer a "Continue to {organization}" button back to the domain
  - Off until configured: self-hosters enable it with `PLATFORM_HOSTS` and the multi-host settings (`HOST_HEADER`, `PROTOCOL_HEADER`, `PLATFORM_ORIGIN`, `PUBLIC_CUSTOM_DOMAIN_URL_TEMPLATE`, no `ORIGIN`), documented in `docs/tenant-mode.md`; requires backend 2.24.0 or later

### Fixed
- Server-side requests to the backend over `INTERNAL_API_URL` now honour their timeouts, so a slow backend no longer stalls page loads for minutes.

### Security
- Sign-ins on a custom domain last only until the browser closes ("Remember me" is not offered there), and the backend ends those sessions when the domain is removed, fails, moves or is switched off.
- Links back from account emails to a custom domain never carry the email's token, not even in the `Referer` header.


## [2.23.0] - 2026-10-24

### Added
- **Organization brand colors**: organizations can theme their pages with their own primary and accent colors
  - Organization, event, series, membership, questionnaire and resources pages, plus the `/embed/*` documents, use the organization's colors in light and dark mode, including dialogs, popovers and toasts; the poster ribbon follows the brand primary
  - A **Brand colors** section in the organization admin settings with color pickers, a live light/dark preview that shows when a color was adjusted for readability, and a reset to Revel defaults
  - Saving brand colors requires backend 2.23.0 or later

### Security
- DOMPurify, which sanitizes rendered Markdown, is upgraded to 3.4.17 to patch newly published sanitizer bypasses; `zod` and the server-side `undici` are upgraded to patch denial-of-service vulnerabilities.

## [2.22.3] - 2026-10-21

### Security
- The image now actually runs Node 22.23.4: the base image is pinned to `node:22.23.4-slim`, because the floating `node:22-slim` tag still resolved to 22.23.3 and v2.22.2 shipped without the updated root store that distrusts the compromised eMudhra intermediate CAs.

## [2.22.2] - 2026-10-21

### Security
- The image is rebuilt on Node 22.23.4, whose updated root store distrusts the eMudhra intermediate CAs compromised in October 2026, for the frontend server's outbound HTTPS calls.

## [2.22.1] - 2026-10-16

### Fixed
- The "let's revel" wordmark in social preview (OG) images and the email logo now uses a typographic apostrophe instead of an opening quote

## [2.22.0] - 2026-10-13

### Changed
- **Organizer alerts for tickets and series passes have their own settings**: owners and staff now see separate "Ticket sold", "Ticket cancelled", "Ticket refunded", "Series pass sold" and "Series pass cancelled" entries in per-type notification settings, with descriptions in all six languages. These are optional and can be switched off independently of your own purchases.
  - Your own ticket confirmations, cancellations and refunds are "Always on" for everyone, organizers and staff included; the old note saying those toggles only control organizer alerts is gone
  - The "you may miss bookings" warning for organizers now follows the new organizer alert types
  - Requires backend v2.22.0 or later

## [2.21.0] - 2026-10-12

### Added
- **Notification settings now say which emails can't be turned off**: account settings shows the "Some emails always arrive" notice (previously only on the unsubscribe page), with a short reminder under silence-all.
- **Warning for organizers and staff who switch off booking alerts**: owners and staff of an organization see a non-blocking warning when silence-all, an empty channel list, or disabling a transactional alert (new tickets, cancellations and refunds, RSVPs, questionnaire submissions, membership and invitation requests) means they may miss bookings and pending reviews. Saving is still allowed.

### Changed
- Per-type notification settings no longer offer a toggle that can't take effect: receipts and notices about your own purchase or account (payments, ticket confirmations, cancellations and refunds, subscription notices, bans, system announcements) are marked "Always on". The ticket toggles stay for organizers and staff, where they control organizer alerts only.

## [2.20.0] - 2026-10-05

### Added
- **Hide the footer's Solutions column on self-hosted instances**: set `PUBLIC_HIDE_SOLUTIONS_FOOTER=true` to drop the Solutions marketing links (including the referral link) from the footer, read at runtime so no rebuild is needed; the remaining columns fill the row. Unset by default, so the hosted app is unchanged.

## [2.19.0] - 2026-10-05

### Added
- **Bot check on registration (Cloudflare Turnstile)**: `/register` shows a Turnstile widget whenever the backend publishes `turnstile_site_key` on `/version`, and sends its token with the signup; nothing changes while the backend has Turnstile off
  - The widget resets after a failed submit (tokens are single-use), and the page re-reads the site key if it couldn't be loaded the first time
  - If an ad or script blocker stops the widget from loading, the page explains how to allow `challenges.cloudflare.com` instead of failing silently
  - CSP allows `https://challenges.cloudflare.com` in `script-src` and `frame-src`

## [2.18.2] - 2026-10-04

### Fixed

- Signing in no longer fails with "Invalid response from server", and account pages (`/account/profile`, `/account/settings`, `/account/security`) no longer fail with a server error. Server-rendered pages could intermittently receive API responses they couldn't read, caused by a faulty network library version; the library is now pinned to a fixed release.

## [2.18.1] - 2026-10-03

### Fixed

- Account pages (`/account/profile`, `/account/settings`, `/account/security`) no longer fail with a server error for some users. Server-rendered pages now always receive API responses in a format they can read, and if an unreadable response still arrives they retry it once instead of crashing.

## [2.18.0] - 2026-10-02

### Added

- **EU country rules**: organizations see the rules that apply to their country, and the app enforces them where you sell and invoice.
  - A "Country rules" card in billing settings names your country and lists its restrictions and notices, with a link to the country docs page.
  - Invoicing modes the country does not allow (e.g. Croatia, Portugal, Romania, Slovenia, Greece, Hungary) are disabled with the reason next to them. Belgium (Peppol), Poland (KSeF) and Spain (Verifactu) get advance notices. Fiscal-system notices (Croatia, Slovenia, Greece, Hungary) appear beside the attendee-invoicing mode selector.
  - The Basque Country (TicketBAI) and Navarre (NaTicket) get their own wording and docs links instead of the Spain copy.
  - In the tier editor, online card payment is disabled up front where the event's country blocks it (e.g. Italy), and existing online tiers there show a banner with a "Change payment method" action.
  - On the event page, tiers and series passes that cannot be paid online show a disabled "Not available online" button with an explanation before you start checkout. Priced offline and door tiers in Italy show reservation copy.
  - Tickets show country-specific fiscal details in the ticket view.
  - When checkout, issuing an invoice, resuming a tier or changing invoicing mode is refused under a country rule, the reason is shown inline.
- **Documents to issue yourself**: a new billing page (`/org/[slug]/admin/billing/skipped-documents`, owners only) lists the attendee invoices and credit notes Revel skipped under a country policy. You can filter and search them and mark each one as issued with the document number from your own system.
  - Ticket lists show an "Invoice to issue yourself" badge on those sales and have an "Invoice skipped by Revel" filter.
  - Attendee invoice drafts that can no longer be issued show the reason and a "Can't be issued" badge, and their Issue button is disabled.
  - A "Documents to issue yourself" daily summary appears in notification settings, where you can mute it. Its in-app notification opens the documents page for owners and the filtered ticket list for staff.

### Changed

- The logo, favicon, app icons and social sharing images now use the designer's official artwork. The wordmark in share images shows the correct apostrophe in "let’s".
- Landing page sign-up buttons carry campaign tags through registration, and organizations created from a campaign link are attributed to that campaign. Guests sent to log in from organization creation come back to the same link with its tags.

### Fixed

- Country names in Portuguese use European Portuguese spellings (e.g. "Roménia" instead of "Romênia").
- Spanish, Italian, French and Portuguese wording of the compliance and invoicing copy reviewed. Spanish now uses "factura rectificativa" for credit notes and "NIF-IVA" for VAT ID throughout.

## [2.17.0] - 2026-10-01

### Added

- Notification settings list "Organization setup tips" (occasional reminders when your organization is still private, has a forgotten draft, or has gone quiet) with a readable name and description, so you can turn them off. Unsubscribe links from these emails offer a one-click stop for setup tips only.

### Changed

- Pages become interactive much sooner on slow phones: each page now loads only the translations it uses instead of every message in every language. On mobile, the menu and language picker no longer ignore taps for several seconds after the page appears.

## [2.16.0] - 2026-09-30

### Added

- **Mute an organization's announcements**: any signed-in member or attendee can mute an organization's announcements from its page. It stops them on every channel, and they stay readable on the page. Followers use the announcements toggle in their follow menu, which is the same setting.
  - A "Muted organizations" list in `/account/settings` shows everything you have muted and lets you unmute each one.
- **Undeliverable address banner**: when Revel has stopped emailing your address after a bounce, an invalid or blocked address, or a spam complaint, a banner explains why and since when. It says tickets and receipts are still in the app and offers "Change email address" and "Contact support". It appears across the app (dismissible for the session) and in account settings.
- The unsubscribe page offers a one-click "Stop these emails" for the kind of email the link came from. For organization announcements it mutes just that organization.
- People invited to an event without a Revel account can stop invitation emails from the link in the invitation, with a single confirmation button.

### Changed

- Unsubscribing from an email now turns off email only. In-app notifications stay on, "silence everything" stays off, and the page lists the mail that always arrives (tickets, receipts, payment and refund notices, legal and platform notices).
- After saving unsubscribe preferences, the page shows the confirmation with a "Go home" link instead of redirecting to the homepage after 3 seconds.
- When inviting people to an event would go over the organization's daily limit of invitations to people without an account, the invite dialog shows the reason and keeps every address, so you can trim the list and retry. The dialog also stops you from sending more than 500 addresses at once.

### Fixed

- Expired or invalid unsubscribe links now show the "Invalid or Expired Link" page, with a way to log in and manage preferences, as soon as they open instead of failing when you save.
- Turning email back on in notification settings now restores email for every notification type, instead of leaving types switched off by an earlier unsubscribe.
- After saving notification settings, the Save button no longer stays enabled, and a second save no longer resends unchanged settings.
- Changes made while notification settings are still saving are no longer overwritten when the save finishes.
- The heart on the Following button no longer disappears when you hover over it.
- Event, organization, series, listing and other single-URL pages, and the sitemaps that list them, no longer tell search engines that language versions exist when they don't. Only the translated landing pages list language alternates.

## [2.15.0] - 2026-09-29

### Added

- **Sign in with Revel (OAuth apps)**: third-party apps can ask to act on your Revel account, shown only when the backend has the OAuth provider switched on.
  - A consent page at `/oauth/authorize` shows the app, whether it is verified, and the permissions it wants (payment-related ones are marked), with Allow, Deny and a "Switch account" link. Signed-out users sign in and come straight back to the same request.
  - `/account/connected-apps` lists the apps you have authorized, with their permissions and dates, and lets you remove any of them.
  - `/account/developer-apps` lets developers register their own apps (public or confidential), view and rotate a client secret that is shown only once, edit details and permissions, upload a logo, deactivate and delete apps.
- Organizers can give a ticket tier its own check-in window ("Check-in opens" / "Check-in closes"), stored relative to the event start so it survives rescheduling, duplication and recurring series. Tiers without one follow the event's check-in window, and a warning appears if the resulting window is empty.
- Tier cards and ticket details show an "Entry: …" window in the event's timezone when the tier has its own check-in window.

### Fixed

- Signing in from a Follow, Request invitation, Contact, RSVP, claim-invitation or join link, or from an error page, now returns you to the page you started on (including its query string) instead of the dashboard.
- Resending the verification email from `/register/check-email` keeps the page you were heading to, so the new link still lands there.

## [2.14.1] - 2026-09-27

### Changed
- SEO landing pages (Eventbrite alternative, self-hosted, privacy, queer, kink, community and club pages) rewritten in all six languages to match what Revel actually does today: the Eventbrite page now describes the real event and ticket-tier import instead of a CSV attendee import that never existed, claims that weren't true (consent management, Stripe required for self-hosting, potluck dietary handling, auto-approval rules, competitor price figures) are gone, and shipped features like reserved seating, guest checkout, discount codes, waitlists, invoices and VAT, guest-list and address visibility, recurring series and lifetime membership plans are now covered.

## [2.14.0] - 2026-09-27

### Added

- **Credit notes for buyers**: `/account/invoices` lists every credit note issued against an invoice, and each one has its own PDF download.
- Organizers can record a full or partial refund when cancelling a paid offline or at-the-door ticket. The dialog makes clear they return the money themselves and no payment is moved; the refund counts in the event's revenue figures.
- The box-office sell panel shows door staff the amount to collect for the chosen seat and tier (the seat's category price where the tier prices it), and confirms the recorded amount once the ticket is issued.

### Changed

- Box-office tickets show how they were sold: comps read "Comp" and door sales read "Door sale" in Manage Tickets and the check-in dialog, instead of the tier's "At the Door".
- Invoices that were only partly refunded are marked "Partially credited" on the buyer's invoices page.

### Fixed

- Fully refunded invoices no longer disappear from the buyer's invoices page; they stay listed as "Cancelled / credited".
- A box-office sale on a seat whose price category the tier doesn't price is flagged before submitting, instead of failing after "Issue ticket".
- Cancelling a paid ticket waits until its refund details have loaded, so the refund option can't be skipped by cancelling too early.
- Invoice PDF downloads no longer get blocked as pop-ups when the PDF takes a moment to generate.
- Long names no longer push the org admin Members, Staff, Requests, and Tiers grids wider than the screen on phones.

## [2.13.1] - 2026-09-26

### Changed

- Prices across ticketing and checkout are formatted consistently for your language: tier cards, seat-map and venue labels, cart totals, pay-what-you-can hints, discounts, the VAT preview and referral payouts all show amounts and ranges the same way, instead of a raw `EUR 12.50`.
- Fee copy is corrected: the fixed platform fee is charged per transaction, not per ticket, and the tier form's net-payout estimate now says it assumes a single-ticket order.
- Pay-what-you-can tiers lead with their price range, with "Pay What You Can" as the caption.
- When guest checkout is available, logged-out visitors see "Get Tickets" as the primary button.
- Org admin tabs wrap onto a second row instead of being cut off on narrow screens, and the seat picker and checkout footers lay out cleanly on phones.

### Fixed

- Having Revel open in several tabs no longer logs you out: two tabs refreshing the session at the same moment could wipe the freshly issued session cookie.
- Potluck actions now tell you when you don't have permission instead of showing a generic failure, and deleting an item you can't delete no longer pretends to succeed.
- Admin questionnaire and poll pages show the right error — "not found", "no access", or a temporary server problem — instead of reporting every failure as "not found".
- Questionnaire answer-distribution bars reflect each answer's share of all responses.
- Event addresses no longer repeat the city and country.
- Required questionnaire fields are announced to screen readers.

## [2.13.0] - 2026-09-17

### Added

- **Referral program applications**: a new public `/referral/apply` page where anyone can apply to become a referral partner — a short "how it works" explainer, a form for your email, the code you'd like, and an optional note, and clear outcomes for a code that's already taken, an application you've already filed, or too many attempts from one connection. It's reachable from *Solutions* in the footer and from a section on `/account/profile` for users who aren't referrers yet; people who already have a code are pointed at `/account/referral` instead. The page and both entry points only exist while the backend's referral-applications feature is switched on.
- Registration links carrying a referral invite (`?referral_invite=…`) now name the code that invited you and prefill the invited email address, which stays fixed so the invite can't be lost by editing it. An invite link that no longer resolves quietly falls back to the ordinary registration form.

### Fixed

- Referral codes keep the capitalisation you typed and are matched case-insensitively. A code like `test-partner` is no longer rewritten to `TESTPARTNER` on registration — where it matched nothing — and iOS no longer capitalises the first letter as you type it.

## [2.12.4] - 2026-09-16

### Fixed

- Duration fields keep the unit you picked while you retype the amount: clearing the box no longer silently flips the picker back to hours, so a refund bracket set to *Days* and retyped as `7` saves 7 days, not 7 hours. The same flip affected the waitlist offer expiry, the questionnaire retake window, and a tier's cancellation deadline. Emptying a refund bracket's amount and clicking away now restores the value you had instead of saving a 0-hour bracket, and a half-typed negative number is no longer read as a cleared field.

## [2.12.3] - 2026-09-15

### Fixed

- Ticket cancellation and refund terms are shown again before you pay: each tier in the checkout sheet states whether the ticket is non-refundable, or its refund brackets, cancellation deadline, and any flat fee. Since the cart checkout rewrite these were only visible *after* purchase, so buyers agreed to a policy they had never seen. Free tiers and tiers with no policy set stay silent, as before.

## [2.12.2] - 2026-09-14

### Fixed

- Numeric fields across the app can be cleared and edited down again, the way the event ticket limit was in 2.12.1: backspacing the last digit of a questionnaire's minimum score or maximum attempts, a question's scoring weight, a file-upload limit, a recurring event's generation window or repeat interval, a seat grid's rows and columns, a seat nudge offset, a sector's curve and stagger, or a duration amount no longer refills the field with the minimum — so a value can be lowered or replaced by typing instead of only appended to. Each field now settles when it loses focus, clamping an out-of-range entry then instead of rewriting it mid-keystroke.
- Negative seat-nudge offsets and sector geometry values can be entered at all: typing the leading `-` used to be turned into `0` before its digits could follow.
- Editing a seat grid's rows or columns now creates a single undo point per change instead of one per keystroke.

## [2.12.1] - 2026-09-12

### Fixed

- The event-level "Max Tickets Per User" limit can be edited again: backspacing its last digit no longer refills the field with `1`, so the limit can be lowered or replaced by typing instead of only appended to (setting it to `5` previously meant typing the `5` and then deleting the leading `1`). The value settles when the field loses focus — an empty or zero entry falls back to the minimum of `1`, and a decimal or exponent keeps the number entered (`10.5` becomes `10`) instead of being truncated to `1`.

## [2.12.0] - 2026-09-12

### Changed

- Guest checkout and RSVP refusals now explain what to do next instead of surfacing a bare error: a guest whose email already has an account gets sign-in / create-account buttons with that email prefilled, and a guest cart that is too large to email gets a "Log in" link plus a "Split your purchase" button that returns you to the cart with everything intact. Translated in all six languages.

### Fixed

- Seats picked on the seat map no longer disappear from the cart the moment you confirm the selection — the cart summary bar could vanish entirely, and the seats stayed held server-side until their hold expired, which could later resurface as a spurious "no capacity" error.
- Apple Wallet and Google Wallet now tell a temporary pass-generation failure apart from a deployment that has no wallet credentials: the first says passes are temporarily unavailable and to try again later, instead of the misleading "not configured for this event".
- Signing in from a guest checkout or RSVP error now returns you to the page you came from instead of stranding you on the dashboard.

## [2.11.0] - 2026-09-09

### Added

- **Campaign attribution**: `utm_*` tags on a landing URL now travel through browsing and into checkout (event/organization/series cards, listing filters and pagination, and the embed loader all carry them), with zero storage on the visitor's device — and organizers get a "Sales by source" breakdown on the tickets admin page with per-campaign counts and click-to-filter rows.

### Fixed

- Failed saves are no longer silently swallowed as successes across the app: when the backend rejects a change, the ticket-tier editor now keeps the dialog open and shows the error (previously it closed as if saved), bookmark and notification read/unread toggles roll back instead of sticking, dietary preference/restriction edits, Telegram connect (the real reason now shows next to the code field), invitation-request cancellation, and questionnaire-file deletion all surface the failure instead of reporting success.

## [2.10.0] - 2026-09-08

### Added

- **Eventbrite integration**: organizations can connect an Eventbrite account and cross-list their events.
  - Owner-only Integrations page under org admin (also reachable from the admin dashboard quick actions): connect or reconnect an Eventbrite account, pick which Eventbrite organization to link, toggle auto-sync, and disconnect — with clear landing states after the OAuth round-trip and a translated explanation for every error the connection can hit.
  - New **Listings** tab in the event editor: create an Eventbrite draft, publish it, push updates, and follow a per-field sync report; while a sync is running the tab polls so status stays live.
  - Ticket sales visible on both sides: per-tier sold counts from Eventbrite next to Revel's own, with totals in the listing header.
  - Ticket sales can be paused and resumed per tier — on Eventbrite, and on Revel itself via a new switch on the tier card; paused tiers show a badge, and attendees see honest "sales paused" messaging instead of a generic unavailable state.
  - Import existing Eventbrite events into Revel as draft events, with per-event progress, failure details, and a link to each created draft.

## [2.9.0] - 2026-09-07

### Added

- "Book a call" button on the landing page (in both the hero and the closing panel) when a demo-booking link is configured on the backend; it opens in a new tab and only appears once the link is set, translated in all six languages.

### Fixed

- Picking a daily/weekly digest in notification preferences no longer immediately shows "Invalid time format" with Save disabled — the send time returned by the API (with seconds) is now accepted as-is.
- A rate-limited or temporarily failing backend no longer makes public pages (events, organizations, series, questionnaires, polls, join links) report "not found": visitors now get a proper "Just a Moment" temporarily-unavailable page — localized in all six languages — instead of a misleading 404.

## [2.8.2] - 2026-09-06

### Fixed

- Long email addresses (and email-shaped display names) no longer overflow the Submitter Information card on the questionnaire submission review page — they now wrap inside the card.

## [2.8.1] - 2026-09-06

### Fixed

- Signing in no longer appears to succeed and then silently drop back to logged out on self-hosted or containerized deployments where the public API address isn't reachable from inside the frontend container: the session-refresh call — and the potluck endpoints — now go through the internal API address like every other server-side request.

## [2.8.0] - 2026-09-04

### Added

- **Single sign-on (OIDC)**: "Continue with …" buttons on `/login` and `/register` for any identity provider the backend has configured, with a dedicated `/auth/callback` that signs you in and returns you to where you started; failed sign-ins show a translated explanation on the login page. A new "Linked sign-in methods" card on `/account/security` lists your connected providers and lets you unlink one (with confirmation).
- **Guest invitation links**: on an invitation-link join page for an event that allows attending without an account, anonymous visitors get a "Continue as guest" option; the invitation token then travels with them to the event page — unlocking the invited-only tiers the link grants, and staying attached through guest checkout and guest RSVP (and across reloads via a cookie fallback).

### Fixed

- Guests confirming a checkout or RSVP via email no longer hit a generic "No data returned from confirmation" wall — the page now shows the backend's actual reason (tier not allowed, sale window closed, expired token, …), localized where recognized, and clicking an already-used confirmation link shows the "already confirmed" message instead of an error.
- Logged-out visitors no longer see an enabled purchase button on ticket tiers they aren't allowed to buy (invited-only or members-only tiers): the card now shows a disabled button with a visible "Not Available" reason.

## [2.7.1] - 2026-09-04

### Added

- **Club membership SEO page**: a new `/club-membership-management` landing page (also under `/de`, `/it`, `/fr`, `/es`, `/pt`) speaks to gyms, yoga studios, dance schools and choirs — memberships, members-only classes with a plain RSVP, series passes as class packs, and Wallet membership cards — with a FAQ, `hreflang` alternates, and a place in the sitemap, footer and use-case grid.
- **"For clubs & studios" panel** on the home page, between the venues and communities panels, with a membership-card illustration showing a members-only class RSVP.

### Changed

- Home page hero now also rotates "class 🏋️" and describes Revel as the platform "for communities, clubs and independent venues" (all six languages); the features panel gains a fifth "Memberships & passes" card.
- README and web-app manifest positioning widened from LGBTQ+/community events to communities, clubs and independent venues.

## [2.7.0] - 2026-09-01

### Added

- **Cart checkout**: buying tickets is now one cart-first flow for every buyer type, replacing the per-tier purchase-dialog chain.
  - Quick-buy +/− steppers directly on tier cards, a sticky summary bar with running total and seat-hold countdown, and a single **Buy** button — one reservation, one payment session, no matter how many tiers are in the cart.
  - A single (skippable) checkout sheet collects per-ticket names, pay-what-you-can amounts, zone and accessible-seating choices, a cart-level discount code with honest per-tier applicability feedback, a multi-item VAT preview, and billing details.
  - Seated tiers join the cart via **Pick seats…**; seat holds now live as long as the cart, with a visible countdown, and the venue overview map hands selected seats straight into the cart.
  - Guests get the same steppers, seat picker, and checkout sheet — including discount codes — with an email-confirmation step for carts that aren't paid online, now supporting multiple tickets across multiple tiers in one confirmation.
  - Ticket limits are now layered: per-tier availability, the event-wide ticket budget, and your personal cap combine into a clear "N tickets left for you at this event" line.

### Changed

- The seat map no longer auto-opens for visitors who already hold a ticket, and buying additional tickets is now governed by the backend's purchase-eligibility check rather than a dialog-only rule.

### Fixed

- RSVP deadlines are now counted in calendar days in your timezone: a deadline on the day after tomorrow no longer reads "in 1 day", single-step values use the locale's idiom ("tomorrow", "übermorgen"), and deadlines under 24 hours away keep hour-level urgency. Relative timestamps across the app share the same engine, and an unparseable date no longer crashes the page.
- Invoices with mixed VAT rates (e.g. 22% + 10% items) no longer claim a single VAT rate on `/account/invoices` and the org-admin attendee-invoices view — they now show a rate-less VAT total plus a per-rate breakdown table (rate / net / VAT / gross), matching the invoice PDF.
- A guest's held seats could be silently released before they clicked their confirmation email, and a stale anonymous hold could survive into checkout and free confirmation-pending seats after a later sign-in — both races are fixed.

## [2.6.0] - 2026-08-18

### Added

- **High-fidelity seat geometry** for seated venues:
  - Rows can now curve (theater-style arcs), stagger, and align left/center/right, with per-row overrides — no longer just rectangular grids. Every save bakes an explicit position for every seat, so the buyer map renders exactly what the organizer laid out.
  - The sector editor is now WYSIWYG: seats are shown at their real coordinates, so what you edit is what checkout renders, with a live geometry panel alongside.
  - A new **Adjust seats** mode allows dragging or arrow-key nudging individual seats, rotating them, appending seats to a row, adding seats anywhere, and removing them — with full session undo/redo (`Cmd/Ctrl+Z`).
  - Seat rotation is visible to buyers too, rendered as a seat-back notch on the checkout map.
  - When adjusted seats no longer fit a drawn sector outline, a dialog offers to auto-fit or clear the outline instead of failing the save.

### Changed

- All seat surfaces (designer, editor, checkout map) now share one visual language: dark poster-ink panel, solid price-category color dots, dimmed unavailable seats (the X marks are gone), a circular selection ring, and a clear amber keyboard-focus ring.
- The organization admin header and tab strip now scroll away with the page instead of staying pinned, leaving only the global navbar fixed — more room for content on every admin page.

### Fixed

- Seats next to an aisle no longer sit one unit apart between the editor and the buyer map: the legacy editor stored aisle-shifted positions with an off-by-one that disagreed with its own aisle rails. Re-saving an existing sector with aisles applies the correction.

## [2.5.1] - 2026-08-12

### Changed

- The **Download PDF** button now looks and behaves identically on tickets, series passes and membership cards. Ticket PDFs are saved in place instead of opening in a new tab (which popup blockers could suppress) and are named after the event (`<event-slug>-ticket.pdf`) rather than a raw ticket UUID.

### Fixed

- Admin tab strips no longer bleed off both edges of a phone screen — on the organization Members and Blacklist pages the first and last tab were pushed outside the viewport and could not be scrolled to.
- Sticky admin bars no longer stack into each other: page-level bars pinned themselves at a fixed offset that only matched the mobile admin header, so on wider screens they sat *inside* it and the translucent layers smeared together. They now follow the real header height, and on viewports under 640px tall (a landscape phone) the sticky chrome is dropped entirely instead of eating the screen.
- Two pages no longer scroll sideways on a phone: organization settings (the Stripe action buttons ran past the right edge, and a long contact email now truncates with its full address on hover), and the embed builder (the code snippet now scrolls inside its own box).
- Ticket PDF download failures now show a translated message instead of hardcoded English.
- Downloaded PDFs and wallet passes no longer occasionally fail to save in Firefox and Safari, where the download could be cancelled before the browser had read it.
- Pages no longer appear unstyled after a new deployment on iOS Safari, which had been restoring a cached copy of the old page that referenced assets no longer being served. Long-lived tabs also notice a new deployment and reload fully on the next navigation.

## [2.5.0] - 2026-08-11

### Added

- **Membership cards**: every membership on "My Memberships" now has a "Show card" button that opens the member's card — organization branding, their name and pronouns, tier, member-since date, and a QR code — plus Add to Apple Wallet, Add to Google Wallet and Download PDF where the organization has them configured. The card is an identity credential, not a ticket: it never admits anyone by itself, its validity is checked at the moment it is scanned, and it is shown for paused, cancelled and banned memberships too, each stating in words what a scan of it will report.
- **Verify a card at the door**: organizations gain a scanner at Members → Verify a card (and from the admin quick actions) that works outside any event — a clubhouse door, a members' night. Each scan shows the member's photo, name, pronouns, tier and true status, with paused, cancelled and banned called out explicitly rather than reported as a failed lookup. The camera stays live between scans, and a manual code field is always available. Requires the "check in attendees" permission.
- **Membership cards at event check-in**: the event scanner now accepts membership cards as well as tickets and series passes. A member holding exactly one ticket for the event is checked in on the spot; otherwise nothing is checked in and staff get a report showing who the person is, whether their membership is live, and which tickets they hold — each with its own Check in button.

### Changed

- Gender-inclusive wording now applies across all six languages. German follows the gender-star convention consistently — including the SEO landing pages, which a catalog sweep never reached — and drops the ungrammatical `Mitglieder*innen`. French uses neutral rephrasing with the point médian as a fallback; Italian, Spanish and Portuguese use neutral rephrasing only, with no glyphs, since screen readers mangle them.

### Fixed

- Large parts of the German and Italian interface no longer appear in English despite the language being set: 661 German and 589 Italian strings shipped as the untranslated English original and have now been translated, with terminology matched to the wording used in Revel's emails.
- Download errors on ticket, series-pass and membership PDFs no longer surface raw technical text (for example a network error's `ECONNRESET from upstream`); every failure now shows a translated message.
- Generated pass and PDF filenames no longer end up with a doubled hyphen when the event or organization name ends in punctuation.

## [2.4.0] - 2026-08-11

### Added

- **Add to Google Wallet**: tickets and series passes gain an "Add to Google Wallet" button alongside the existing Apple Wallet one (ticket list, ticket detail modal, series-pass downloads), using the official badge artwork localized for all six languages. On Android the Google button is listed first, on iOS and desktop the Apple one — nothing is ever hidden.
- **Organizer refunds**: organizers can refund online (Stripe) ticket payments from the app — full or partial — via a new refund dialog in the tickets admin showing the amount paid, refunds so far, quick amount suggestions, an optional internal reason, and the refund history. Cancelling a ticket can now optionally include a refund, and cancelling an event offers an opt-in "Refund all tickets" background sweep with a per-currency preview against the available Stripe balance and a "Retry refunds" resume button. Refunding no longer implies cancelling: a refunded ticket stays valid, and active tickets can carry a partial-refund badge.
- **Virtual events and VAT place of supply**: the event form gains a Taxes section with a "Virtual event" checkbox and a VAT-country override (with effective-country readout and a mismatch warning suggesting a tax adviser). For virtual events the address field becomes "Address or meeting link", and a meeting-link address renders as a clickable "Virtual event" row on the public event page instead of leaking a raw URL. Checkout shows a reverse-charge notice for virtual EU B2B buyers and an interim-VAT disclaimer for virtual B2C sales.
- **Organizer payout transparency**: the landing-page fee calculator gains an "I'm charged VAT on the platform fee" checkbox that folds VAT into the totals, and online ticket tier forms show a "You get: ~€X per ticket" net-payout preview computed from the organization's actual fee rates and VAT treatment.
- Pending pay-at-the-door tickets now show a "Pending payment confirmation" pill next to their downloads, clarifying that PDFs and wallet passes become valid only once payment is confirmed.

### Changed

- Tickets admin actions were rebalanced: Check In, Confirm payment, Refund payment and Cancel Ticket are inline on each row, while Make member, Manage on Stripe and the rarer actions live in the row's three-dot menu; short data columns no longer wrap.

### Fixed

- Dates and times are now fully localized: month and weekday names follow the UI language everywhere (German previously saw half-English output like "Fr., Okt. 24 • 20:00"), date ranges use locale-aware punctuation, ranges straddling a DST change label each end with its own timezone abbreviation, and Portuguese short dates keep a textual month.
- Dashboard RSVP and ticket cards, invitation lists, and questionnaire assignments now show times in the event's timezone, matching the event page — previously they silently used the viewer's local clock.
- The RSVP deadline on the event page no longer doubles its preposition ("RSVP by in 6 days" and equivalents in every language) — the relative time now stands alone under an "RSVP deadline" label, and the exact cutoff date and time is shown beneath it.
- The announcement composer's event picker is now a searchable typeahead; previously it was a plain dropdown capped at 100 events, so in larger organizations every event past the cap was missing and could never receive an announcement.
- New events keep the end date and time entered at creation — the create request silently dropped it, so every new draft became a 24-hour event until the next save repaired it. One-off events created from a recurring series' date list are now correctly attached to their series.
- Opening the paid-ticket checkout no longer fires a failed billing request for buyers who never saved billing details — billing data is only fetched once the "request invoice" section is opened.

## [2.3.3] - 2026-08-05

### Fixed

- The "let's revel." logo now looks the same everywhere and matches the brand styleguide. The navbar, the page footer and the landing page's closing panel each drew it differently: the letter-spacing varied, the full stop was red in one place, amber in another and plain in the third, and the word "revel" was missing its purple-to-crimson brand gradient throughout.

## [2.3.2] - 2026-08-05

### Fixed

- Keyboard focus is now clearly visible on the call-to-action buttons of the SEO landing pages: on the purple poster bands the focus ring used the theme colour and was barely distinguishable from the band, and is now drawn in white over a purple gap, identically in light and dark mode.
- Status pills (membership, ticket, request and event states) now read correctly in screen readers: their longer descriptions — such as "Membership status: Active" — were silently discarded by assistive technology and are now announced, without the visible label being read twice. The membership pill on the dashboard also announced the raw internal status value instead of the translated label.

## [2.3.1] - 2026-08-05

### Fixed

- Organization logo stickers no longer show decorative heart emoji around the logo (join pages, series page, questionnaire bands), and the event page header no longer shows the organization's logo twice — the "organized by" sticker already carries it.

## [2.3.0] - 2026-08-05

### Changed

- Landing page redesigned as a full-bleed color-block poster: brand-gradient hero with a rotating headline noun, amber pricing panel with direct fee comparison, dedicated panels for communities and for venues/theaters (premium seating), ticket-stub feature stubs, and an open-source panel. Replaces the card-grid landing page.

### Fixed

- On **Create organization**, the "you already own an organization" and "verify your email" notices no longer let the periwinkle header band bleed through their top edge — both now sit on an opaque card like the creation form does.

## [2.2.0] - 2026-08-03

### Added

- **Optional ticket holder names**: organizers can untick a new "Require ticket holder names" setting on ticketed events (in the event editor, the creation wizard, and recurring-event templates). With names off, logged-in checkout shows no holder-name inputs at all, and guest checkout needs only an email address — no first/last name. Holders can be named or renamed after purchase: ticket owners from their ticket in **My tickets**, admins from the event tickets table (blocked once a ticket is checked in or cancelled), and the admin ticket search now matches holder names too.

### Changed

- Returning from a Stripe checkout (tickets, series passes, membership subscriptions) can now travel through opaque, UUID-based URLs that immediately redirect to the usual event, series, or membership page — the backend starts emitting them in an upcoming release. Organization and event names no longer appear in the URLs shared with Stripe. Slug URLs are untouched, and older in-flight checkout sessions keep working.

### Fixed

- Buyers who never set a name on their profile no longer get their email address stamped onto tickets as the holder name (and from there onto the Stripe payment description and invoice). Such tickets now fall back to the localized "Guest" placeholder, and blank holder names render as the purchaser's identity across my-tickets, the admin table, and check-in.

## [2.1.0] - 2026-08-01

### Added

- **Embed builder**: a new **Embed** tab under org admin turns the embeddable-events feature into something you can actually reach. Pick what to embed (the organization's event list, a single event, or a series), set theme, language, frame title and sizing, tune the list filters, and watch a live preview of the real embed as you go. Copy either the loader script or a plain iframe for CMSes that strip `<script>`. Event cards gain an **Embed on your site** action that opens the builder pre-pointed at that event. Only content an anonymous visitor can load is offered, so a copied snippet can't render an error page on your own website.

### Fixed

- The org admin tab strip no longer clips its last tabs on narrower desktop windows — **Settings** was cut off and reachable only by typing its URL. The strip now scrolls.

## [2.0.0] - 2026-07-31

### Added

- **Venue seating**: end-to-end reserved seating, from venue design to seated checkout and the box office.
  - Interactive seat-map picker for buyers: a positional venue map with pan and zoom, per-seat prices, a price-category legend, a live estimated total, and full keyboard accessibility (roving focus grid). Also available to guests buying without an account.
  - Selecting a seat places a short server-side hold, so two buyers can never claim the same seat; if someone else grabs it first, the conflict and its reason are shown immediately.
  - Best-available tiers: buyers pick a price category and quantity, and the venue assigns the best remaining seats.
  - **Venue designer** for organizers: draw sector blocks, place and rotate the stage, lay out rows and seats, and paint seats with price categories — with a coverage warning listing exactly which seats are still unpainted or unpriced. Buyers viewing a single sector see a stage-direction indicator.
  - Per-seat-category pricing on ticket tiers: a category price editor in the tier form, server-resolved per-seat prices on the buyer map, and tickets recording the actual price paid.
  - **Box office**: door sales, comps, reseating, and assigning or overriding seats at check-in, with attendee debt rolled up per order.
  - Organizers get a notification when a refund cannot be matched to a ticket, with a link that opens the right place to resolve it.
- **Membership subscriptions**: organizations can sell recurring memberships, and people can hold, pay for, and manage them.
  - **Tiers and plans** under org admin → **Members**: create and edit membership tiers — each with an optional gating questionnaire and an optional approval requirement — and attach subscription plans to them (monthly, yearly, one-off lifetime, or free).
  - **Subscribing**: members pick a tier and a plan and pay through Stripe's hosted checkout; free and lifetime plans activate without a payment step. The membership appears as soon as the payment confirms, without needing a refresh.
  - **My memberships** (`/account/memberships`): every membership you hold, with its plan, status and payment history, plus change-plan, cancel, and rejoin actions.
  - **Applications**: apply to a tier that requires approval, answering its questionnaire where one is attached; organizers review applications in a **Requests** tab and approve, reject, or force-approve them.
  - **Organizer visibility**: a subscription metrics strip and a **Subscription payments** tab on the Members admin, membership revenue folded into org financials, staff-side revival of a lapsed membership, and migration of existing subscribers onto a tier.
- **Public membership page**: memberships have their own `/org/[slug]/membership` page listing every published tier and its plans, instead of sitting on the organization landing page where they pushed events and resources below the fold.
- **Embeddable events**: organizers can embed Revel on their own website — a filtered event list for an organization, a single event, or an event series — via a one-line loader script or a plain iframe. Embeds honour `?theme=light|dark|auto`, resize themselves to their content, and are also discoverable over oEmbed, so pasting a Revel link into a supporting editor produces a live card. They are server-rendered and ship no application JavaScript to the host page.
- **Attendance visibility**: a new **Attendance visibility** section in the event wizard, the event editor and recurring-event templates lets organizers decide separately whether guests see the attendee count, the capacity, and the guest list, with one-click **Open** and **Discreet** presets. Anything withheld is now genuinely absent rather than displayed as a zero, and a full event still reads as full.
- **Membership questionnaires** can finally be authored: the questionnaire type was disabled behind a "Coming soon" badge even though the rest of the flow — the organization default, the per-tier override, and the member-facing fill page — was already in place, so nobody could reach it.
- **Spanish and European Portuguese**: the whole interface is now available in `es` and `pt`,
  matching the locales the backend already sends email in. Both are selectable from the language
  switcher and from your account language setting, and both carry all 7,876 interface strings.
  The six SEO landing pages have Spanish and Portuguese editions too.

### Changed

- Ticket tiers whose seats have different category prices now advertise their real minimum–maximum price range instead of a single misleading price.
- The buyer seat map detects when the venue layout has changed and refreshes itself automatically.
- Ticket tiers with no quantity limit now say "Unlimited" on events that disclose their capacity, instead of showing nothing at all.

### Fixed

- A refused RSVP now explains why it was refused and re-renders the buttons for the step you can actually take, instead of showing an untranslated "No data returned from RSVP".
- An RSVP the server had just refused could be silently re-submitted as if it had merely been a rejected note. It no longer is.
- Field-validation errors coming back from the server no longer render as `[object Object]`.
- Sending event invitations now reports which ticket tiers were rejected, instead of failing with a generic server error.
- The "show pronoun distribution" opt-in is now saved when creating an event or a recurring-event template — previously it was only honoured when editing an existing event, so switching it on during creation quietly did nothing.
- Screen readers now announce membership and application load failures instead of leaving a silent spinner, and the "review pending" caveat is part of the questionnaire-submission link's own name, so it survives link-list navigation.
- Italian and German interfaces no longer fall back to English on roughly 480 strings each —
  including account deletion, privacy and security settings, invitations, and recurring events,
  which had been rendering in English to people who had chosen Italian or German. The
  ineligibility, waitlist and "a spot opened up" messages are covered too.
- Counted phrases now use each language's real plural forms. They were previously built by
  tacking an English "s" onto a noun, which produced wrong text in every other language
  ("3 persona", "3 Platz") and left verbs and adjectives unagreed. Now "3 persone si sono già
  unite", "3 Plätze", "3 invitaciones".
- The preferred-language menu on your profile only ever offered English, German and Italian —
  French was missing since the day it shipped. It now lists every available language.
- The "Free · Open · Secure" tagline on the home page no longer clips the bottom of letters
  that dip below the baseline (visible in Spanish and Portuguese as a cut-off "Seguro").
- The home page welcome now animates its gendered ending in Spanish and Portuguese too, the
  way it already did in Italian.

### Removed

- The legacy `random` seat-assignment mode for seated events — seat selection is now always explicit (buyer-chosen seats with holds) or best-available by price category.

## [1.69.1] - 2026-07-17

### Fixed

- `robots.txt` no longer exempts search crawlers (Googlebot, Bingbot, and others) from the private-area disallows: per-bot `Allow: /` groups silently replaced the `*` rules, letting those bots crawl `/dashboard`, `/account`, `/api/`, org admin pages, and duplicate-content `?page=` URLs. Crawl policy is now coherent: search crawlers allowed under the shared rules, AI-training bots blocked.
- Raw Markdown (`#`, `**`, `*`) no longer leaks into search-result and social-share descriptions for events, organizations, and series — descriptions are stripped of Markdown and HTML before being used as meta text.

## [1.69.0] - 2026-07-16

### Added

- **Attendee notes on RSVPs**: organizers can opt in per event ("Accept a note with RSVPs" in the RSVP options, also available on recurring-series templates) to collect an optional note (up to 500 characters) with each RSVP, including guest RSVPs. Attendees see a note dialog when RSVPing and can edit or clear their note by RSVPing again. Organizers see notes in the attendees list, and can add or edit a note when creating or editing an RSVP on an attendee's behalf.

## [1.68.1] - 2026-07-16

### Fixed

- Organization cover images are no longer cropped in the org profile hero: the full image is shown centered, with a blurred copy of itself filling the rest of the banner strip. Non-panoramic covers (e.g. Facebook-format cover art) previously lost most of their height to the crop.

## [1.68.0] - 2026-07-14

### Changed

- **Two-step online checkout**: online (Stripe) purchases — tickets, guest checkout, pay-what-you-can, and season passes — now reserve your spot first and then start payment as a separate step. Interrupted checkouts can be resumed via the existing **Resume Payment** action, expired reservations fall back to a fresh reservation automatically, and a failure to start payment shows a clear, retryable error message in every UI language.

### Fixed

- The membership subscription drawer no longer gets permanently stuck on a loading spinner.
- The season-pass purchase button is now disabled when the price quote fails to load, instead of remaining clickable.
- The discount-code edit page shows an error message instead of a blank page when the code fails to load.

## [1.67.0] - 2026-07-13

### Added

- **Org subscription policy editing**: a new "Subscription policy" section on the org admin **Settings** page lets owners set the membership **grace period** (days) and **refund policy** (rich text). Every save round-trips both fields, so editing one setting never silently wipes the others.
- **Member-facing refund policy**: the organization's membership refund policy is now shown to prospective members in the Request-Membership dialog before they submit.
- **RSVP on behalf of an attendee**: org admins can create an RSVP for someone directly from an event's attendees list.
- **Reorderable membership tiers**: membership tiers can now be reordered from the org Members admin.
- **Multi-select RSVP status filter**: the attendees list can be filtered by several RSVP statuses at once.
- Richer link previews: a versioned Open Graph share image and a dedicated square `og:logo` mark for social and chat unfurls.

### Fixed

- Reordering ticketing steps now rolls back cleanly when a save fails, instead of leaving the steps in the wrong order.
- The `/join/org` invitation page no longer crashes during server-side rendering when opening an org invite link.
- Following an invitation link (`/join/event`, `/join/org`) is more reliable — server-side page loads no longer fail with internal connection errors.
- Organization and event names containing accented or international characters now render correctly in flash notifications (fixed garbled text).
- The registration form no longer drops values when the browser autofills fields mid-typing.
- Dashboard search now cancels superseded queries correctly, preventing stale results from a previous search term.
- Assorted UI fixes surfaced by end-to-end testing: mobile layout overflow on narrow screens, a notification item showing stale content, focus being stolen on the login and registration forms, and low-contrast status badges.

## [1.66.0] - 2026-07-09

### Added

- **Season passes (series passes)**: buy one pass covering every event in a series, and sell them as an organizer.
  - Series pages show a "Season passes" section with live pro-rata pricing (struck-through full price once events have passed, "N of M events remaining"), payment-method hints, and a purchase dialog supporting free claims, offline reservation (pay at venue), and Stripe checkout.
  - New "My passes" page (`/dashboard/passes`) listing held passes with status, coverage progress, a pass QR code, and PDF + Apple Wallet downloads; pass-derived tickets are badged "Season pass" in My tickets.
  - Series admin dashboard gains a "Passes" tab: create/edit/delete passes (price, pro-rata discount, currency, payment method, visibility, sales window, quantity cap, per-event tier mapping) and a searchable holders dialog with offline payment confirmation and cancel-with-reason.
  - The event ticket admin list badges season-pass tickets and can filter by source (all / direct purchase / season pass), and the QR check-in scanner accepts season-pass codes.

### Fixed

- Icons and bullets on the landing page's secondary feature cards (Build Community, Flexible Ticketing, Potluck Coordination, Multi-Language Support) are clearly visible again in both light and dark mode after the rebrand left them nearly invisible.

## [1.65.1] - 2026-07-08

### Changed

- German UI text is now gender-inclusive throughout: every person reference uses the gender star (`Teilnehmer*innen`, `Nutzer*innen`, …), replacing masculine generics and unifying the previously mixed participle/colon conventions.

### Fixed

- The language switcher works again — picking a language reloads the page in the chosen language instead of silently doing nothing (regression from a dependency upgrade).
- The Admin button on the dashboard's "My Organizations" cards no longer overflows the screen on mobile; actions now stack below the organization info.
- German attendee counts no longer use wrong grammar ("5 Teilnehmern" → "5 Teilnehmer*innen").

## [1.65.0] - 2026-07-08

### Added
- "See all / Show fewer" toggle on the dashboard organizations section, so you can expand past the first 3 organizations.
- Share button on event and organization token cards, opening the token share dialog (previously unreachable).
- Calendar days with exactly one event are now directly clickable, opening that event.
- Duplicating an event now prefills the new start date from the source event, rolling past start dates forward to the next future date at the same time of day.

### Changed
- **2026 rebrand — "Bubble" + Nata Sans ships for everyone**: new permanent look with the official brand palette — lavender paper light mode, aubergine club dark mode with a lavender glow primary, crimson heart accent, amber highlight — sticker-round corners, the Nata Sans typeface app-wide, and the "let's revel." lockup replacing the "Revel" wordmark in the header. All color pairs pass WCAG AA contrast and simulated color-blind separation checks; the demo/staging brand switcher is retired.
- Relative timestamps ("2 hours ago") now use the browser's built-in localization, so they follow the UI language for every locale (including French) instead of only English, German, and Italian.
- The default social-share card is now the gradient "let's revel" logo, and share titles lead with "Event Management for Communities".

### Fixed
- Switching the app language now sticks — it no longer reverts on the next page load — and no longer briefly flashes a "500 Server Error" page.
- Link previews for event and organization pages no longer sometimes show the generic Revel card instead of the event/org cover (duplicate `og:image` tags removed).
- Event status badges now show "Past" instead of "Full" for events that ended while at capacity.
- File-upload conditional questions in the questionnaire editor are now created, updated, and deleted correctly (they were silently handled as free-text questions, leaving orphans behind).
- A file-upload question weight of `0` no longer silently resets to the default `1.0`.
- The fee calculator no longer shows `Infinity`/`NaN` percentages or negative amounts for empty or invalid ticket prices.
- Accessibility: the fee-calculator and confirm-payment dialogs now move focus in on open, trap it, close on Escape, and restore focus on close; attendee status filters and invitation selection buttons announce their toggle state; file-upload and poll-form labels now focus their inputs when clicked; required file-upload questions are announced to screen readers; and many visual-only titles across banners, modals, empty states, and menus became real headings.

### Security
- Upgraded dependencies to patch multiple high-severity vulnerabilities (prototype pollution and denial-of-service issues in form handling, markdown parsing, HTML sanitization, and related libraries).
- Session token payloads are now validated at runtime; malformed or unexpected tokens are rejected instead of trusted.
- Removed debug console logging that exposed raw tokens and cookies in the browser console, plus a raw query-state "Debug info" dump on the notification settings page.

## [1.64.0] - 2026-07-01

### Added
- **Brand identity evaluation (demo/staging only)**: a new opt-in brand switcher, visible on the demo/staging environment and in local development, lets testers preview four candidate 2026 rebrands against the current **Legacy** look — **Gradient** (full-page purple→crimson wash), **Midnight** (near-black with neon accents), **Crimson** (hot, crimson-led), and **Mono** (stark black & white) — each with full light and dark modes. The default stays Legacy, so normal visitors see no change. Foundation only: the new palette (Hearty Purple / Light Crimson / Amber highlight, purple→crimson gradient) and the Nata Sans typeface are wired through the existing design tokens, with the final visual design to follow.

### Changed
- **New Revel logo & favicon**: the browser tab icon, app icons (apple-touch), and theme color now use the 2026 gradient "R" mark for everyone. On the candidate brand themes the header home button becomes the "let's revel." lockup; Legacy keeps the current "Revel" wordmark.

## [1.63.0] - 2026-06-29

### Changed
- **Localized dates**: every human-facing date now follows your chosen UI language with textual months everywhere — no more browser-locale numeric dates (`6/7/2026`) or mismatched month names. Native `datetime-local` inputs across admin flows (event/poll duplication, generate-now, record-payment, waitlist cutoff, org-token expiry, recurrence end, schedule editor, admission deadline, and more) now share the `DateTimePicker` with an unambiguous textual readback line.
- Dashboard **Upcoming RSVPs** list filter is now URL-driven multi-select (`?status=yes,maybe`) with accessible toggle chips (All / Going / Maybe / Not going); the dashboard card links straight to the matching Going + Maybe view, so the count and the list agree.

### Fixed
- The dashboard **Upcoming RSVPs** count now includes both **Going** and **Maybe** responses (was Going only), so a tentative RSVP you're most likely to forget is no longer hidden.
- Dates no longer ignore the app language — switching the UI language now updates them (e.g. an app set to English or Italian on a French browser no longer shows `Week of 1 Juin – 7 Juin 2026`). French dates also no longer silently fall back to US English formatting.

## [1.62.1] - 2026-06-28

### Fixed
- First-time visitors whose browser language is not English no longer see the landing page briefly render in that language and then flip to English; the page now stays in the detected language consistently.
- The "Welcome to Revel" heading no longer stays stuck in the browser's language while the rest of the page is shown in another language.

## [1.62.0] - 2026-06-22

### Added
- **Organization financials**: new owner-only Financials page (`/org/{slug}/admin/financials`) showing revenue, refunds, net income, and per-VAT-rate breakdowns by currency and event, with year/quarter/month period filtering, sorting, and a multi-currency switcher.
  - On-demand revenue & VAT report download (`RevenueReportButton`) scoped to the selected period.
  - Scheduled report delivery via a `revenue_report_cadence` setting (none/monthly/quarterly) in org settings, requiring a billing email.
  - Per-event revenue card now shows the same VAT/net-taxable/rate-bucket breakdown.
- **Event schedule / timeline**: events can display a session timeline (start/end times in the event's timezone, location, description, and a Required badge) on the public page, with an inline editor for organizers to add repeatable sessions.
- **WYSIWYG description editor**: the raw-markdown editor across all description fields (events, orgs, tiers, questionnaires, polls, resources, venues, profiles, announcements) is now a rich-text editor with a formatting toolbar (bold, italic, strikethrough, headings, lists, blockquote, code), a link-insertion dialog, and a visual/source toggle.
- **Image cropping for all uploads**: event, organization, and event-series logos and cover/banner images now open a crop-and-reposition modal before upload (previously only profile pictures), so you control the framing instead of the server auto-cropping. Cropped logos preserve PNG transparency.
- **French (`fr`) language support**: full French translation catalog, language switcher option, and French SEO landing pages.
- **Top-level org-admin Tickets tab**: ticket management is reachable without drilling into a specific event, via a picker of ticketed events (auto-redirects when there is a single active ticketed event).
- **Open-ended events**: an explicit "Open-ended event" checkbox replaces the misleading "leave blank" copy; when off, an end time is required. Open-ended events show the start plus an "Open-ended" hint everywhere (detail, header, calendar, admin list, RSVP card, recurring-series templates).
- **Announcement scheduling**: send-now or scheduled delivery (absolute date/time, or relative to event start/end), a Scheduled admin tab with badges, and an unschedule action.
- "Also email people who join later" option for event announcements (delta-send to new sign-ups).
- Guest sign-in prompt (`EventGuestSignInPrompt`) for logged-out event visitors, listing what they unlock (potluck, announcements, who's coming, dietary preferences) instead of showing silent empty states.
- Manual ticket-code entry fallback in the QR check-in scanner for when the camera fails, plus specific per-error messages and an HTTPS guard.
- Next/Previous navigation (with "n of m" position) when reviewing questionnaire submissions, respecting the list's current filter/sort.
- "Total earned" revenue box on the event ticket-admin page, showing gross with a net/refunded sub-line per currency.
- Sortable ticket list (by tier, price, status, payment method, purchase date) with sort persisted in the URL; mobile sort selector.
- Per-ticket discount badge in the ticket-admin list showing the applied discount code and amount off.
- Immediate "you're all set — buy your ticket / RSVP now" confirmation when a questionnaire submission is auto-accepted (no evaluation required), with an "Auto-accepted" status badge for submissions that grant access without review.
- Audience descriptor on announcement cards (who can see it).
- "What does membership grant?" collapsible disclosure explaining concrete membership benefits on org member pages and the public request-membership prompt.
- Attendee-list visibility control surfaced next to the profile photo uploader (auto-saving).

### Changed
- **Event times now render in the event's timezone** (with the timezone abbreviation and a disclaimer) across event cards, headers, details, eligibility deadlines, and ticket tiers, instead of the viewer's local zone.
- Feature-flag-gated UI is now hidden when the backend capability is disabled: "Create organization" CTAs/route and Telegram connect cards/fields disappear (with a note) when off.
- Invite-link expiration now uses a date/time picker (matching the edit form) and prefills from the event start date; coupon validity prefills from a single scoped event. Empty means never expires.
- Pressing Enter in date/time pickers now commits the value and closes the popup instead of submitting the form.
- Event announcements moved up directly under Event Details (with a tinted card) for discoverability.
- Past, closed, and cancelled events can now be edited from the org-admin events list.
- Notification dropdown: removed the redundant type chip and relaxed the body clamp from 2 to 4 lines.
- Discount-code admin page fully localized; clearer past-visibility announcement copy distinguishing in-page visibility from emailing.
- Authenticated landing page now leads with a Dashboard CTA; "Browse Events" is secondary.
- Discount-code delete now distinguishes hard-deleting unused codes from deactivating used ones, with matching icons, confirm copy, and toasts.
- Roughly 1,265 previously-hardcoded user-facing strings across the app are now translated (en/de/it/fr).
- The image cropper now has a draggable zoom slider in place of the +/− zoom buttons, and its rotate controls were removed.
- The home page's multi-language highlight now lists French alongside English, German, and Italian.

### Fixed
- The navbar now reflects login immediately after signing in (including 2FA), without needing a manual page refresh.
- Eliminated the light-mode flash (FOUC) that dark-mode users saw on initial load and navigation in production.
- Single-ticket checkout no longer fails when the buyer's display name is empty (falls back to a localized "Guest" placeholder).
- Ticket expiration countdown is now announced to screen-reader and keyboard users (was hover-only).
- The language picker now closes when you click elsewhere on the page or press Escape, not only via its toggle or selecting a language.

## [1.61.1] - 2026-06-14

### Fixed
- Restored API calls and backend-served images on deployments pointed at a non-default backend, whose origin was previously blocked by the Content Security Policy.

## [1.61.0] - 2026-06-14

### Changed
- The API endpoint is now resolved at runtime, so a single build can target any backend (self-hosting); deployments must set `PUBLIC_API_URL` at runtime or the app falls back to `http://localhost:8000`.

### Fixed
- Cancel-ticket dialog no longer shows contradictory payment notes when the refund is €0, and explains a €0 quote by surfacing the most recent expired refund window.
- Language switcher now shows ISO codes (`en`/`de`/`it`) instead of country flags.

## [1.60.0] - 2026-06-13

_Maintenance release — internal, tooling, or dependency changes only._

## [1.59.3] - 2026-06-12

### Fixed
- Restored login and registration in production, which were failing with a "Field required" error because server-rendered POST request bodies arrived empty at the backend.

## [1.59.2] - 2026-06-10

### Fixed
- Restored all server-rendered pages, which had stopped loading due to a redirect loop on internal API calls.

## [1.59.1] - 2026-06-10

### Changed
- Location-based "nearest first" ordering on server-rendered pages now uses the real visitor's IP rather than the server's, improving distance-sorted results, geolocation, and rate-limiting accuracy.

## [1.59.0] - 2026-06-02

### Added
- **Event cancellation reason**: organizers can attach an optional message when cancelling an event; it's shown to all participants on the public event page and included in the cancellation notification. The cancel flow now uses a proper dialog (replacing the old browser confirm prompt) and is reachable from both the admin events list and the event edit page.

### Fixed
- Sitemap pages no longer return errors to crawlers (request page size now respects the backend limit).

## [1.58.0] - 2026-05-28

### Added
- Duplicate a questionnaire or poll from its card or detail header, opening a pre-filled create form.

## [1.57.0] - 2026-05-26

### Added
- **Bookmark events**: signed-in users can bookmark events from event cards and the event detail page, with a "Bookmarked" filter on the dashboard. The card indicator appears only on already-bookmarked events (top-left, clear of status chips), and bookmarks sync across all views.

## [1.56.0] - 2026-05-25

### Added
- **Polls**: full admin experience (create/edit with audience, anonymity, and scheduling controls, plus lifecycle actions and a copyable voter link) alongside a public voter page; polls get their own navigation item and dashboard tile.

## [1.55.0] - 2026-05-21

### Added
- **Advanced waitlist offers**: admins can configure waitlist behavior and issue, revoke, or reactivate offers; the public event page surfaces waitlist position, reserved spots, and an active-offer banner with a live countdown, plus a matching notification.
- "Calendar" shortcut on the public organization page, linking to that org's events pre-filtered in calendar view.

### Fixed
- "Confirm Payment" no longer appears on cancelled tickets in the organizer's ticket list.
- Waitlist offer claim button now disappears once the offer expires.

## [1.54.0] - 2026-05-18

### Added
- **Self-served email change**: users can change their account email from the security card, with a public confirmation page that supports confirming on a different device.

## [1.53.0] - 2026-05-18

### Changed
- Series picker and admin series cards now distinguish grouping vs. recurring series with dedicated icons and a corner type badge; the recurring label reads "Automatic".

### Fixed
- Editing an existing event no longer fails validation when its start time is in the past (organizers can update details after an event has begun).

## [1.52.0] - 2026-05-16

### Added
- Composite duration picker (number + unit) across four admin forms.

### Changed
- Subscriptions admin table shows the membership type/tier, and the create-subscription dropdown groups plans by tier.

### Fixed
- Page tabs no longer became unclickable after creating a subscription.

## [1.51.0] - 2026-05-15

### Added
- **Staff-managed membership subscriptions (offline)**: admin surfaces to create and manage subscriptions, plus a read-only `/account/memberships` page and a membership card on the public organization page.

### Changed
- Event series list now leads with a "New recurring series" call to action; the legacy empty-series form moves to a secondary link.
- Renamed "Private" to "Invitation only" across the event UI (visibility, event type, address visibility, badges, filters); event invitation-message field gains explanatory helper text.
- Profile first, last, and preferred name are now optional.

### Fixed
- "Edit template" on the recurring-series dashboard no longer 404s.

## [1.50.2] - 2026-05-11

### Fixed
- Currency selector in tier and discount-code forms now offers the full set of 30 supported currencies (and drops the unsupported BGN).

## [1.50.1] - 2026-05-09

### Changed
- Public questionnaire submission redirects back to the event immediately (no artificial delay), keeping the spinner visible until navigation.
- Event editor: enabling "Allow guest attendance" now warns about incompatible settings, the waitlist toggle gains a "How does the waitlist work?" explainer, and the recurring-event wizard explains what a template event is.

### Fixed
- On validation failure the event editor scrolls to the first invalid field and shows a toast, instead of leaving the error off-screen.
- Blacklist and invitation dialogs keep their submit button reachable on small/mobile viewports.
- Conditional questionnaire sub-questions no longer lose their dependency link when edited.

## [1.50.0] - 2026-05-08

### Added
- **Organization contact method**: orgs can choose None, an email link, or an in-app contact form (email/form options gated on a verified contact email); a contact button appears on the public org page and the event-detail org card.
- Technical SEO foundation: structured data (Event, Organization, Series, FAQ, HowTo, etc.) and hreflang across public pages.

## [1.49.0] - 2026-04-25

### Added
- **User-initiated ticket cancellation & refunds**: buyers see a cancellation preview (refund amount, fees, deadline, remaining windows) and can cancel eligible tickets; the refund policy is shown before payment. Admins get a per-tier refund-policy editor (bracketed refund percentages, flat fee, cancellation toggle and deadline), and ticket tables show refund-status pills.
- **Recurring events**: a create-recurring-series wizard with an accessible recurrence-rule editor (frequency, weekly/monthly modes, end boundaries) and a live human-readable summary.

## [1.48.1] - 2026-04-17

### Fixed
- The "Feedback" questionnaire type can now be selected when editing a questionnaire (previously only on creation).
- Long invitation dialogs (create/edit/bulk) keep header, footer, and submit button reachable on small viewports.

## [1.48.0] - 2026-03-31

### Added
- **Attendee billing & invoicing**: a reusable billing-profile form in account settings, an `/account/invoices` page (buyer invoice list + PDF download), and a VAT preview during ticket checkout for both authenticated and guest flows. Org admins get an invoicing-mode toggle (none/hybrid/auto) and attendee invoice and credit-note management pages.

### Fixed
- Pricing card and fee calculator now note that platform fees exclude VAT where applicable.

## [1.47.1] - 2026-03-28

### Fixed
- PDF ticket downloads and referral payout statement downloads now resolve against the backend origin instead of the frontend, so the files download correctly.

## [1.47.0] - 2026-03-26

### Changed
- **Refreshed landing hero**: warmer gradient tagline ("Free. Open. Safe."), a subtle radial glow, and an animated shine effect on the "Revel" wordmark (with reduced-motion and unsupported-browser fallbacks); the navbar logo now always links to the home page.

## [1.46.0] - 2026-03-25

### Added
- **Unlisted events**: a new visibility option for events that are reachable only via direct link and hidden from browse/search; staff and owners still see them in admin views with an "Unlisted" badge.

## [1.45.0] - 2026-03-24

### Added
- **Tier-linked invitations**: invitations and invitation links can now grant access to specific ticket tiers via multi-select, with tier restrictions for visibility and purchasing; non-purchasable tiers are greyed out on the public event page.
- Event admins can toggle `public_pronoun_distribution` to choose whether pronoun statistics are visible to all attendees or only to org staff and owners.

### Fixed
- Reordering questions in the questionnaire editor now persists, and reordering uses arrow buttons instead of drag-and-drop.

## [1.44.0] - 2026-03-23

### Added
- **Referral program**: referral code entry on registration (auto-filled from `?ref=`), an account referral settings page (Stripe Connect, billing, self-billing), a payouts history page with statement downloads, and referral links in the user menu for referrers.
- "Show already accepted" toggle on the dashboard invitations page (accepted invitations are hidden by default).
- Copy-to-clipboard button for each discount code in the admin discount-codes list.
- `.m4a` audio uploads are now accepted.

### Changed
- Discount code inputs (purchase and admin creation) now enforce alphanumeric-only characters, including Unicode letters.

### Fixed
- The event share button now shows a success/error toast when copying the link.

## [1.43.0] - 2026-03-20

### Changed
- Questionnaire editing: multiple options can be marked correct even when multiple answers are disabled; LLM evaluation guidelines are hidden when evaluation mode is manual.
- Questionnaire create/edit now defaults to Manual evaluation, with Hybrid and Automatic marked "Coming soon"; save failures surface the backend error detail. Retake-cooldown hints and countdowns were corrected (0 means immediate retake; fixed an erroneous "Available tomorrow").

### Fixed
- Ticket and tier prices no longer get corrupted on save under non-English browser locales (e.g. `33.33` becoming `33.31`); currency/decimal fields now accept locale-aware input and display.
- Expired or fully-used invitation links now show a clear "Link No Longer Valid" page instead of a confusing 404.
- Translated remaining hardcoded English pricing strings on the landing page.

## [1.42.0] - 2026-03-19

### Added
- Billing name field on the organization billing info form.

### Changed
- The billing nav badge now blinks only when Stripe is connected, platform fees apply, and billing info is incomplete, and updates immediately after saving.

## [1.41.1] - 2026-03-17

_Maintenance release — internal, tooling, or dependency changes only._

## [1.41.0] - 2026-03-17

### Fixed
- Questionnaire max-attempts value now loads correctly when editing (previously reset to 0), and the field was added to the create form.

## [1.40.1] - 2026-03-11

_Maintenance release — internal, tooling, or dependency changes only._

## [1.40.0] - 2026-03-11

### Added
- **VAT billing**: organization billing settings (country, VAT rate, address, email), plus invoices and credit notes pages.
- `requires_evaluation` toggle on questionnaires: when evaluation is off, evaluation mode, min score, LLM guidelines, and related submission UI are hidden.

### Changed
- Free-text questionnaire answers now allow up to 1000 characters (was 500).

### Fixed
- The navbar now reflects profile and picture changes immediately without a page refresh.
- Long custom invitation messages are truncated with a "Show more" toggle.

### Removed
- Ticket tier selection from invitation create/edit/bulk-edit dialogs and invitation links (tier linking no longer enforced on invitations at this point).

## [1.39.2] - 2026-03-09

### Fixed
- Claiming an invitation that has an attached questionnaire no longer triggers an infinite loop.

## [1.39.1] - 2026-03-08

### Fixed
- Audio and video attachments from the API now play correctly (added the missing `media-src` content-security-policy directive).

## [1.39.0] - 2026-03-08

### Changed
- **Single-page event editor** replaces the multi-step event wizard: essentials first then details on creation, all fields on one page (with tabs for ticketed events) on edit, plus sticky save bars; "Edit Event" and "Ticketing" CTAs added to the tickets and attendees pages.

### Fixed
- Audio recorded via the browser (WebM) now plays back correctly.

## [1.38.0] - 2026-03-08

### Added
- Pronoun distribution in the questionnaire summary, and CSV/export buttons (with auto-download) on the questionnaire summary, attendees, and tickets admin pages.

## [1.37.0] - 2026-03-05

### Added
- **Discount codes**: full admin CRUD under org admin — list page with search, status/type filters, pagination, and inline enable/disable and delete; create and edit pages with code, type, value, currency, validity dates, and usage limits; scope assignment across series, events, and tiers; and per-code usage statistics.
- Discount-code redemption at checkout: a collapsible "Have a discount code?" field in the ticket confirmation dialog that validates the code and shows the original price struck through alongside the discounted price; a `?discount=CODE` link pre-fills and opens it automatically.
- Ticket-type filter (Ticketed / Free RSVP) on the events listing sidebar, mobile filter sheet, organization profile, and dashboard.

### Changed
- Currency selectors are now restricted to EUR, USD, GBP, CHF, and EU member-state currencies.

### Fixed
- Event info now shows the event type instead of the event's visibility setting.

## [1.36.11] - 2026-03-03

### Fixed
- Management of tokens that grant staff access is now restricted to organization owners.

## [1.36.10] - 2026-02-27

### Changed
- The ticket purchase flow now always shows a guest-name field (pre-filled with your display name) to avoid checkout validation errors, and tier buttons use clearer labels (Buy Ticket, Claim Free Ticket, Reserve Ticket, Get Ticket).

### Fixed
- The navigation bar now clears immediately on logout, and the homepage call-to-action buttons adapt to signed-in versus signed-out state.

## [1.36.9] - 2026-02-25

### Fixed
- Pay-what-you-can tiers now route to the correct checkout endpoint.

## [1.36.8] - 2026-02-24

### Security
- Added DOMPurify sanitization and HTML escaping for user-supplied content rendered as HTML (markdown bodies, invitation/whitelist requests, org join page, SEO metadata).

## [1.36.7] - 2026-02-23

_Maintenance release — internal, tooling, or dependency changes only._

## [1.36.6] - 2026-02-23

_Maintenance release — internal, tooling, or dependency changes only._

## [1.36.5] - 2026-02-23

### Fixed
- Restored the production deploy by correcting Content-Security-Policy directives.

## [1.36.4] - 2026-02-23

### Security
- Hardened the map-embed against XSS and updated dependencies.

## [1.36.3] - 2026-02-17

### Fixed
- Ticket price display now prioritizes the actual payment amount.

## [1.36.2] - 2026-02-17

### Fixed
- Guest checkout dialogs now properly surface errors and eligibility states.

## [1.36.1] - 2026-02-17

### Fixed
- The ticket purchase button no longer stays stuck in a processing state after a non-online pay-what-you-can checkout.
- Flattened heading sizes in notification bodies for consistent display.

## [1.36.0] - 2026-02-16

### Changed
- The ticket preview now offers a PDF download instead of a QR-code image download.

## [1.35.3] - 2026-02-16

### Fixed
- Resolved 401 errors on cold start by moving token refresh into server hooks.

## [1.35.2] - 2026-02-15

### Fixed
- Ticket tiers now preserve the backend ordering instead of being re-sorted by price.

## [1.35.1] - 2026-02-14

### Fixed
- Tags now appear on the organization detail page, matching event and series pages.

## [1.35.0] - 2026-02-14

### Added
- **Pay-what-you-can check-in**: capture `price_paid` for offline / at-the-door PWYC tickets during check-in, with the tier's PWYC range shown and the field pre-filled.

### Changed
- Event, organization, and series cards now use the high-resolution social preview image for cover art instead of the low-res, blurry thumbnail.

### Fixed
- Ticket checkout now keeps the confirmation dialog open with a loading spinner until the server responds, instead of closing immediately and leaving no feedback.
- Questionnaire edit checkboxes no longer revert to stale values after saving.

## [1.34.0] - 2026-02-13

### Added
- **Questionnaire summary page**: a new admin view with submission/approval stats, status breakdown, score statistics, and multiple-choice answer distributions, with event/series filtering.
- Per-event toggle on questionnaire create and edit forms (for admission questionnaires).
- Up/down buttons to reorder ticket tiers, with optimistic updates.

### Fixed
- Submission stats now use server-side totals instead of only counting the current page of 20 results.
- Resolved an infinite loop in the questionnaire assignment modal.

## [1.33.0] - 2026-02-10

### Added
- **Maintenance banner**: a global, severity-styled banner driven by the `/api/version` endpoint, with client-side expiry, per-session dismissal, dark mode, and i18n (en/de/it).

## [1.32.4] - 2026-02-10

### Added
- "Include past events" checkbox in the questionnaire assignment modal, enabling post-event feedback questionnaires.

## [1.32.3] - 2026-02-08

### Fixed
- Admin attendees and tickets pages now show RSVPs and tickets for past events instead of empty lists.

## [1.32.2] - 2026-02-08

### Fixed
- Announcement event picker now shows a "No events available" message instead of an endless spinner when there are no events, and adds an "include past events" option for targeting past events.

## [1.32.1] - 2026-02-05

### Fixed
- Editing an announcement now loads its full content; previously the body was empty and saving failed with a validation error.

## [1.32.0] - 2026-02-04

### Added
- Invitation tokens are now auto-claimed on login (not just after signup), with toast notifications naming the organization or event.

### Changed
- Questionnaire editing workflow improvements: open creation in a new tab, redirect to the edit page after creating, allow editing any questionnaire (not just drafts), explicit Edit/Cancel buttons, stay on the edit page after saving, and a "New Resource" button plus focus-based auto-refresh in resource assignment modals.
- Footer redesigned into a symmetrical layout with separate frontend/backend version labels; "Send Feedback" moved to the Resources column.

### Fixed
- Resource descriptions now render markdown (bold, italic, links) instead of raw syntax.

## [1.31.0] - 2026-02-03

### Added
- **Venue info modal**: a "More info about the venue" link surfaces detailed venue information (address, capacity, Google Maps link, embedded map, markdown description); venue descriptions now support markdown.
- Info icon next to footer version numbers to signal that hovering reveals release notes.

## [1.30.7] - 2026-02-03

### Added
- "Waives apply deadline" option in the event invitation modal.

### Fixed
- Event details (address, map URL, embedded map) now refresh immediately after RSVP so attendee-only fields appear without a manual reload.

## [1.30.6] - 2026-02-03

### Changed
- Footer polish: Solutions section split into two columns to reduce height, with hover tooltips on version links showing GitHub release notes (fetched lazily and cached).

## [1.30.5] - 2026-02-03

### Changed
- Creating and claiming a potluck item is now a single atomic action, reducing duplicate notifications.

## [1.30.4] - 2026-02-02

### Fixed
- Changing the interface language no longer occasionally reverts to the previous language due to a race condition.

## [1.30.3] - 2026-02-01

### Fixed
- Fixed a 404 from the dietary-preferences link on the profile page.
- Event creation wizard now scrolls back to the top when changing steps.

## [1.30.2] - 2026-01-30

### Fixed
- Fixed a crash on step 2 of the event wizard where tooltips on the questionnaires section triggered a missing-context error, leaving UI elements unresponsive.

## [1.30.1] - 2026-01-29

### Fixed
- The event wizard now validates step 2 before letting you advance to the ticketing step.

## [1.30.0] - 2026-01-27

### Added
- **Audio recording for questionnaires**: record audio answers directly in the browser for file-upload questions, with an inline player offering 1x/1.5x/2x playback speed (remembered between sessions) in submission review and on your privacy page; supports Chrome, Firefox, and Safari.

### Changed
- Clearer password strength feedback: unmet requirements now show in red, the label reads "Almost there" until all requirements are met, and the strength label is color-coded to the progress bar.

## [1.29.1] - 2026-01-27

### Fixed
- Fixed the registration button being stuck disabled on Brave for mobile.

## [1.29.0] - 2026-01-25

### Added
- **Organization announcements**: organizers can create, edit, save as draft, and send announcements with audience targeting from a new announcements admin page (`/org/[slug]/admin/announcements`), with draft/sent tabs and search; quick "New Announcement" actions are available from the dashboard and pre-filled from an event's sidebar. A `send_announcements` permission gates access.
- Published announcements appear in a collapsible section on event detail pages and on organization public pages, rendered as markdown.

## [1.28.2] - 2026-01-23

### Changed
- Minor styling adjustment to the attendee list.

## [1.28.1] - 2026-01-23

### Changed
- German translations now use the informal "you" (du) throughout instead of the formal form.

## [1.28.0] - 2026-01-21

### Added
- Admin tickets page can now mark a payment as unconfirmed (reversing a confirmation), with added translations.

## [1.27.0] - 2026-01-21

### Added
- Event detail sidebar shows effective capacity and warns when a sector's hard limit is exceeded.

### Changed
- Restructured the location fields in the event creation wizard.
- The attendee count now shows in the event sidebar even when no capacity limit is set.

### Fixed
- Per-tier remaining-ticket counts now display correctly.
- Pay-what-you-can ticket amounts are now validated against the allowed range in real time.

## [1.26.0] - 2026-01-20

### Added
- Pronoun distribution breakdown on event detail pages, showing a bar chart of attendee pronouns (with counts, percentages, and a "Not specified" category) below the attendee list on mobile and desktop.

## [1.25.4] - 2026-01-19

_Maintenance release — internal, tooling, or dependency changes only._

## [1.25.3] - 2026-01-19

### Added
- Image cropper modal when uploading a profile picture, letting you crop before saving.

## [1.25.2] - 2026-01-19

### Fixed
- After completing your profile, you're now redirected back to the event you came from instead of being left on the profile page.

## [1.25.1] - 2026-01-18

### Changed
- Profile pictures and organization logos now use optimized thumbnails for faster loading.

## [1.25.0] - 2026-01-18

### Added
- **Profile picture uploader**, plus a "complete profile required" eligibility gate for events that need a full profile.
- **File upload questions** in questionnaires, with a new files-management section on your privacy page.
- **Follow organizations and event series** with customizable notification preferences.

## [1.23.0] - 2026-01-15

### Added
- **Feedback questionnaires**: post-event surveys can now be created (the "Feedback" questionnaire type is no longer "Coming soon"), and attendees see a feedback call-to-action in the event sidebar after an event they attended has ended.
- **Admin impersonation**: admins can impersonate another user, with a persistent banner indicating the active impersonation session.

## [1.22.0] - 2026-01-15

### Added
- Editing UI for draft questionnaires, allowing admins to modify questions on existing questionnaires.
- Additional quick-action cards (Questionnaires, Resources, Blacklist, Venues) on the organization admin dashboard, improving navigation on mobile where tabs collapse.

## [1.21.1] - 2026-01-14

### Fixed
- Returning users with "Remember Me" enabled are no longer shown as logged out after their access token expires; the session is now restored automatically from the refresh token.

## [1.21.0] - 2026-01-14

### Changed
- Pending ticket experience refined: payment instructions now appear only after a ticket is reserved (removed from tier selection and confirmation dialogs), and the pending-ticket status badge shows orange instead of green to match the pending-payment banner.

## [1.20.2] - 2026-01-14

### Fixed
- Notification items in the dropdown now navigate correctly when clicked, including notifications whose target is an absolute URL.

## [1.20.1] - 2026-01-13

### Added
- **Blacklist & whitelist management**: organization admins get a dedicated blacklist admin page, plus blacklist entry and whitelist request management, and a "Request whitelist" flow for users.

## [1.19.0] - 2026-01-12

### Added
- **Maps integration for events**: event addresses become clickable map links, an embedded map can be shown in the event sidebar, and admins can configure a maps link and embed code (with live preview) in the event wizard.
- "Make Member" action on event admin attendees and ticket-holder pages, letting admins add attendees as organization members directly.

## [1.18.2] - 2026-01-11

_Maintenance release — internal, tooling, or dependency changes only._

## [1.18.1] - 2026-01-10

### Fixed
- At check-in, the "Confirm Payment & Check In" button is now enabled for pending tickets that require offline payment confirmation.

## [1.18.0] - 2026-01-10

### Added
- Support for an `apply_before` deadline that controls until when users can submit questionnaires or invitation requests for an event, surfaced in eligibility messaging and configurable in the event wizard.

### Fixed
- Language switching on SEO landing pages now navigates to the correct language-prefixed URL and persists the choice; added missing German and Italian translations across event page components.

## [1.17.1] - 2026-01-10

### Changed
- All notifications are now clickable (falling back to the notifications page when no specific link exists), and a "Mark all as read" button was added to the notification dropdown.

## [1.17.0] - 2026-01-09

### Added
- **Conditional questions**: questionnaires can now show additional questions or sections based on a selected multiple-choice option.
- Eligibility now shows a "waiting for invitation approval" state when a user has requested an invitation to a private event.

## [1.16.9] - 2026-01-08

### Fixed
- `max_tickets_per_user` is now included in event update requests, so the per-user ticket limit saves correctly when editing an event.

## [1.16.8] - 2026-01-07

### Fixed
- Ticket purchasing now falls back to the event-level per-user ticket limit when a tier's own limit is unset.

## [1.16.7] - 2026-01-07

_Maintenance release — internal, tooling, or dependency changes only._

## [1.16.6] - 2026-01-07

### Fixed
- Respect the event-level maximum tickets per user during checkout, instead of falling back to the (much larger) tier quantity.
- Pay-what-you-can tiers now route to the correct checkout endpoint, including offline PWYC tiers that previously hit the regular checkout.
- Surface the manual payment instructions field in the ticket tier form when the payment method is offline or at-the-door.
- Fix a double-toggle bug where clicking a checkbox directly in the questionnaire assignment modals failed to select the item.
- Make draft questionnaire status more prominent with amber styling on the status card, badge, and list view.

## [1.16.5] - 2026-01-06

### Added
- **Remember me**: the login checkbox now works — unchecked keeps you signed in only for the browser session, checked persists your login for 30 days.
- "Already have an account? Log in" link on the homepage, making login reachable on mobile without the burger menu.

### Fixed
- Make the invitations page tabs wrap and use short labels (Requests, Invitations, Links) so they fit on small screens, with German and Italian translations.

## [1.16.4] - 2026-01-06

### Fixed
- Resolve an "endless loading" hang on event pages with many potluck items, caused by excessive debug logging during hydration.
- Prevent browsers (Chromium, Safari) from hanging on the event page by limiting module preload hints.

## [1.16.3] - 2026-01-06

### Fixed
- Markdown content (headers, lists, spacing, indentation) now renders with correct typographic styling.
- Past events admin page: fix broken View, Attendees, and Invitations links, and correct cover image display.

## [1.16.2] - 2026-01-06

_Maintenance release — internal, tooling, or dependency changes only._

## [1.16.1] - 2026-01-06

### Fixed
- Make links inside markdown content visible and clearly interactive (primary color, underline, hover effect).

## [1.16.0] - 2026-01-06

### Changed
- Restrict the questionnaire type selector to the "Admission" type, with "Coming soon" badges on membership, feedback, and generic types; new questionnaires now default to Admission.

## [1.15.0] - 2026-01-05

### Changed
- **Questionnaire builder overhaul**: sections with drag-and-drop reordering, drag-and-drop questions within and between sections, and markdown support across questionnaire description, section description, question text, hints, and reviewer notes.
- Submission and evaluation pages render markdown, and submission detail shows full user info (pronouns, full name, preferred name).
- New questionnaires now default to manual evaluation.

### Fixed
- Remove an incorrect rule requiring at least two options for multiple-choice questions.

## [1.14.0] - 2025-12-28

### Added
- Questionnaire setting to exempt organization members, letting them automatically bypass and pass the questionnaire.

### Changed
- Render event, organization, potluck, notification, and legal-page text as markdown (matching the backend's switch to sanitized markdown), with previews and SEO meta text derived from the markdown.

### Fixed
- Potluck item notes now populate correctly when editing an item.

## [1.13.8] - 2025-12-23

### Fixed
- Clicking "Change RSVP" now actually shows the RSVP buttons instead of only toggling the label.

## [1.13.7] - 2025-12-19

### Added
- Show your current attendee-list visibility setting in the "Who's Coming" section, with a quick link to manage it in account settings.

### Fixed
- Allow users holding an active ticket to claim potluck items (previously only legacy RSVP/ticket formats were recognized).

## [1.13.5] - 2025-12-16

### Fixed
- Add defensive handling for events with missing dates so the event page no longer hangs during server-side rendering.

## [1.13.4] - 2025-12-12

### Added
- New "Community-First Event Platform" landing page (English, German, Italian) highlighting organizations, membership tiers, member-only events, and potluck coordination.

## [1.13.3] - 2025-12-12

### Added
- **Guest multi-ticket checkout**: buy multiple tickets in one flow with per-ticket guest names, seat selection (choose-your-seat, random, or none), quantity controls, and total price calculation.

## [1.13.2] - 2025-12-12

### Fixed
- Replace silent failures and "[object Object]" messages with user-friendly error toasts across all API calls, including network/offline and timeout errors.

## [1.13.1] - 2025-12-12

### Added
- **SEO landing pages**: 15 audience-targeted landing pages in English, German, and Italian (`/eventbrite-alternative`, `/queer-event-management`, `/kink-event-ticketing`, `/self-hosted-event-platform`, `/privacy-focused-events`), each with FAQ accordions and calls to action, linked from a new footer "Solutions" section and a homepage "Use Cases" section.
- Social media links (Instagram, Facebook, Bluesky, Telegram) on organization profiles, with matching fields in organization settings.
- RSS event feed at `/feed.xml` and an OpenSearch browser-integration description at `/opensearch.xml`.

### Changed
- Richer search-engine and social previews across public pages via JSON-LD structured data (breadcrumbs, event/organization listings, venue/place info), an expanded sitemap, and refined robots rules.

## [1.13.0] - 2025-12-12

### Added
- **Multi-ticket purchase**: buy several tickets in a single checkout, with a quantity selector and a guest-name field per ticket holder; tickets now display the guest name and seat (venue, sector, seat) details.
- "Buy More Tickets" and "View All Tickets" actions, plus the ability to cancel a pending ticket reservation.
- **Venue & seating management**: create, edit, and delete venues and their sectors under a new Venues admin section, with an interactive seat-grid editor supporting drag-to-select, configurable grid size, letter/number row labels, invertible row order, and aisle insertion.
- Seat-assignment configuration on ticket tiers (none, random, or user-selected) with a venue/sector selector.

## [1.12.1] - 2025-12-02

### Added
- Spam-folder warnings across email confirmation flows (registration check-email, password reset, and profile email verification) so users know where to look for the message.

### Fixed
- Hardcoded English strings on the password-reset page now translate properly.

## [1.12.0] - 2025-12-01

### Fixed
- Logged-in users now see restricted content (private events/organizations and attendees-only resources) on public pages that previously omitted authentication.
- Changing the interface language as a logged-in user now sticks instead of reverting to the previously saved preference.

## [1.11.0] - 2025-12-01

### Added
- **Address visibility control** in the event wizard: organizers can restrict who sees an event's address (Public, Members Only, Attendees Only, or Private).
- Attendees-only visibility option for resources, restricting content to RSVP-yes attendees and ticket holders, with a matching badge and admin filter.

## [1.10.0] - 2025-11-30

### Added
- **Apple Wallet passes**: download event tickets as `.pkpass` files to Apple Wallet from the event detail page, the dashboard tickets list, and the ticket modal.

### Changed
- Dashboard ticket cards now wrap long event names instead of truncating and show locale-aware purchase dates.

## [1.9.0] - 2025-11-29

### Added
- **Event duplication**: duplicate any event from its action menu, pre-filled with "Copy of {name}", landing on the new event's edit page.
- Inline event slug editing in the wizard with a live URL preview and collision handling.

### Changed
- Event card actions consolidated into a three-dot menu, keeping primary actions (view, tickets, invitations) visible while grouping cancel, close, and delete.

## [1.8.0] - 2025-11-28

### Added
- **Calendar view** for both the public events page and the dashboard, with month/week/year modes, navigation controls, filter integration, and a click-through event detail modal.

### Changed
- Event status model reworked: events can now be Cancelled (visible with a badge but not accepting RSVPs) versus Deleted (permanently removed). The admin events page groups events into Draft, Open, Closed, Cancelled, and Past sections with status-aware actions and color-coded badges.

## [1.7.1] - 2025-11-27

### Changed
- Lowered platform pricing to 1.5% + 0.25 EUR.

## [1.7.0] - 2025-11-26

### Added
- Email-collection step for Stripe Connect: organizers confirm a business email in a modal before connecting, the connected email is shown in the status banner, and an interrupted setup is recoverable via the pre-filled field.

## [1.6.0] - 2025-11-26

### Changed
- Privacy settings consolidated into General Preferences (renamed from "Attendee List Visibility"), removing the duplicate Privacy Settings section from notification preferences.

## [1.5.7] - 2025-11-25

### Fixed
- Organization admin tabs no longer overlap onto a second row on desktop and landscape mobile.

## [1.5.6] - 2025-11-25

### Fixed
- Multiple organization-admin mobile layout issues: overlapping org name and "Owner" badge, tabs scrolling out of view, and text cutoff in notice boxes.

## [1.5.5] - 2025-11-25

### Fixed
- Improved mobile layout of the organization members and staff admin page.

## [1.5.4] - 2025-11-23

### Fixed
- Social/link previews for the homepage now show the correct Open Graph and Twitter card image.

## [1.5.3] - 2025-11-23

### Fixed
- Corrected the OpenGraph preview image so shared event and organization links render properly on WhatsApp and other social platforms.

## [1.5.2] - 2025-11-23

### Changed
- Updated the OpenGraph preview image used for social link sharing.

## [1.5.1] - 2025-11-23

### Fixed
- Switched the OpenGraph image to PNG so WhatsApp and other social previews display correctly when sharing links.

## [1.5.0] - 2025-11-23

### Added
- **Learn More page**: new marketing page detailing platform pricing and features, linked from the footer.
- Password change section in account security settings, including a password-reset request flow.

## [1.4.0] - 2025-11-22

### Added
- Email verification status badge on the profile, with a one-click option to resend the verification email.

## [1.3.3] - 2025-11-21

### Fixed
- Resolved a crash on the `/dashboard/rsvps` page caused by missing event logo/cover data.
- Organization cards and the dashboard now show clean description text instead of raw markdown.
- Event invitation links created via tokens now correctly carry the "grants invitation" setting.
- Fixed unexpected logouts caused by a token-refresh race condition.
- Attendee lists now show the backend-provided display name for each guest.

## [1.3.1] - 2025-11-21

### Fixed
- Restricted (login-required) events now show a "Login to RSVP" / "Login to Get Tickets" prompt for signed-out users instead of an empty action menu.
- Editing an event no longer silently resets fields that weren't on the current step (full form state is now preserved on save).
- Event and invitation descriptions render as formatted HTML with readable line lengths.

## [1.3.0] - 2025-11-20

### Fixed
- Tags added to or removed from events and organizations in the admin edit form now persist correctly, and the Advanced section auto-expands when tags exist.

## [1.2.1] - 2025-11-20

### Fixed
- Improved event detail page layout consistency: cover images no longer stretch on ultra-wide screens, description text keeps a readable width, and location metadata is no longer hidden behind the organization badge on mobile.

## [1.2.0] - 2025-11-20

### Added
- Preview button on draft event cards so admins can view an event before publishing.

### Fixed
- Enabled secure cookies in production to stop unexpected logouts.

## [1.1.1] - 2025-11-20

### Added
- Telegram connection is now validated before notifications can be enabled.

### Changed
- Account creation now enforces password strength requirements (including special-character rules aligned with the backend) before submission.

## [1.1.0] - 2025-11-20

### Fixed
- Event time edits now preserve the local timezone instead of shifting times.
- Password fields can now be pasted on iOS Safari mobile browsers.
- Removed obsolete "free for members" / "free for staff" event options that no longer applied.

## [1.0.2] - 2025-11-20

### Changed
- Replaced the contact page with a direct mailto link.

### Fixed
- Email verification resend now works with the updated email-based request.

## [1.0.1] - 2025-11-20

### Fixed
- The mobile notification dropdown now keeps the "View all notifications" footer button visible while the list scrolls.

## [1.0.0] - 2025-11-19

### Added
- **Membership tiers & ticket tier restrictions**: organizations can define membership tiers, and ticket tiers can be restricted to specific members — surfaced across org pages, event pages, the dashboard, and member management.
- **Legal pages & compliance onboarding**: new `/legal/privacy` and `/legal/terms` pages, a terms-and-privacy acceptance checkbox on registration, automatic invitation-token claiming from `?ot=`/`?et=` links, and a cookie notice.
- Logo and cover-art fallback hierarchy so events without their own artwork inherit images from their event series or organization across cards, headers, invitations, RSVP cards, and ticket cards.

## [0.x] — Initial development (2025-10-27 – 2025-11-18)

The pre-1.0 series established the foundation of the Revel web app.

### Added
- **Project foundation & design system**: bootstrapped the SvelteKit 5 (Runes) app with shared `PublicLayout`/`AuthLayout` layouts, responsive header, slide-out mobile nav, user menu, light/dark/system theme toggle, skeleton loaders, and accessibility primitives (skip links, focus traps).
- **Authentication**: full account flow — registration, login with two-factor (2FA) support, password reset, and rotating-JWT refresh handled transparently in server hooks; automatic invitation/ticket token claiming on sign-up.
- **Account, profile & GDPR**: user profile editing, a settings page with notification and privacy preferences, personal data export, email unsubscribe via tokenized preference links, and a full GDPR account-deletion flow.
- **Event discovery & detail**: public event listing with search, city filter, and sort controls, plus rich event detail pages showing eligibility state, contextual action buttons, and SEO-optimized social-media previews.
- **RSVP & attendance**: accessible RSVP flow, attendee lists, potluck coordination (item claiming with constraints/warnings), guest RSVP and ticket-purchase flow for non-logged-in users, and dietary preferences/restrictions.
- **Ticketing & payments**: complete ticketing system with Stripe Connect onboarding for organizations and an end-to-end checkout flow, multi-currency support, ticket eligibility checks, QR-code check-in scanning, and ticket/invitation management with iCal export.
- **Questionnaires**: creation and management of event questionnaires plus a participant submission flow with bidirectional event assignment and submission evaluation.
- **Organizations & admin**: organization public profiles and settings, event creation/management with status actions and image editing, members/staff management with role badges, membership-request handling, invitation management, a resources manager, and a waitlist management system.
- **Notifications**: in-app notification bell (with mobile support) and notification-request links.
- **Internationalization**: i18n infrastructure (Paraglide) wired across the app.
- **Infrastructure & demo mode**: Docker build + CI/CD for production deployment, the auto-generated TypeScript API client, and a demo mode (signup→login redirect, feedback link).
