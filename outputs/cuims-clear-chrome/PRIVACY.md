# CUIMS Clear Privacy

CUIMS Clear processes portal data on your device to help you sign in to CUIMS,
reduce interruptions, and navigate LMS courses. The developer does not receive,
sell, or share your personal data. There is no developer-operated server,
analytics, advertising, or remote executable code.

## Login and preferences

Saving a login in the extension popup stores your student UID and CUIMS password
in chrome.storage.local on this device. These values are not encrypted by the
extension and are not synchronized through Chrome Sync. Saving credentials is
optional. Use Clear login in the popup to remove the stored UID and password,
or uninstall the extension to remove its local storage.

The extension fills saved credentials into the university login form and can
advance or submit it according to your automation settings. Credentials are
submitted to the university's CUIMS service as part of login, not to the developer.
You can instead enter credentials directly on the portal without saving them.
Chrome's password manager is managed separately by Chrome.

Local storage also holds login automation, quiet-mode, and LMS-view preferences.
Temporary login-attempt counters are kept in the portal tab's session storage;
they do not contain credentials. Version 0.6.2 deleted previously saved extension
credentials; version 0.6.3 cannot recover those values and requires saving them again.

## On-device page processing

CAPTCHA images and text are processed locally by the extension's own
JavaScript. Images are not uploaded.
The extension reads page text and structure to hide optional event and feedback
overlays and to organize LMS course names and links. This content is not sent
to the developer or saved in extension storage.

When you select Open CUIMS or Open LMS, the extension checks your CUIMS session
and, if it has ended, signs in with your saved UID and password in the background.
For the LMS it makes the university's own CU LMS request and opens the LMS URL
CUIMS returns, or opens CUIMS and uses its CU LMS control. SSO URLs and tokens are
not saved in extension storage. The LMS course directory may fetch
additional same-origin /my/courses.php pages using your existing university
session to pair syllabus materials with semester work.

## Attendance

When you open the Attendance or Forecast tab and the last read is more than two minutes
old, or when you press Refresh, the extension reads your own attendance report,
class-by-class attendance record, timetable, date sheet, and duty and medical leave
applications from CUIMS with your browser's CUIMS session, signing in with your saved UID
and password in the background when needed. When you ask on the Marks tab, it also reads
your own Marks View page (assessment marks); opening Marks View on CUIMS hands the same
page over without a request. Nothing runs on a timer in the background.
Attendance figures, the class record, the timetable (with rooms and teachers) and the date
sheet are stored only in chrome.storage.local on this device and are removed by Clear
login. The Forecast tab's projections are calculated on the device from them.

## CUIMS pages and calendar files

On My Time Table, Datesheet and Marks View, the extension redraws the page's own data in a
clearer layout, on the page itself. On the Duty Leave page it selects the External tab and,
when you press Fill CUIMS's form, fills CUIMS's own form fields from the saved attendance
record; it never presses Save or uploads anything. Add to calendar, on those pages or on the 1.0 tab,
builds an .ics calendar file on your device from what the page or the saved attendance
shows, and hands it to the browser's own download. The file is not sent anywhere; adding
it to a calendar app is up to you.

Access is limited to https://students.cuchd.in/* and https://lms.cuchd.in/*.
The extension does not maintain a browsing-history record.

## The 1.0 page

From version 1.0 the extension keeps a few counts in storage.local for the receipt on
its 1.0 tab: how many captchas it read (with the last 24 four-character codes, which
are already used up and cannot sign anyone in), how many logins it pressed, how many
event and feedback dialogs it hid, and how many attendance reads it made. It also keeps
whether you used it before 1.0 (the Founding 100 stamp, decided by the browser's own
install event), your best Proxy Run score, and, if you write one, your time-capsule note.
Semester Wrapped and the day-by-day attendance grid on the 1.0 tab are worked out on the
device from the attendance it already stores. Founders also get two themes, Founding 100 and Black Card.
None of this is sent anywhere. Saving or copying the receipt or a Wrapped card makes an
image on your device; sharing it is up to you. Uninstalling the extension removes all of it.

## Updates

To tell you when a newer version is out, the extension uses Chrome's own update check
(chrome.runtime.requestUpdateCheck), at most every six hours, when the popup opens or a
CUIMS page loads, and when you press Check now or Update. Chrome asks the Chrome Web Store
itself; the extension sends nothing anywhere. Update installs the version Chrome has
downloaded and restarts the extension.

## Limited use

Data is used only to provide the portal features described above, in accordance
with the Chrome Web Store User Data Policy, including its Limited Use
requirements. It is not used for advertising, unrelated purposes, creditworthiness,
or lending. The developer does not have access to your portal data.

## Grades, LMS deadlines and the attendance cards

- **Grades.** The first time the Marks tab opens, or on Read grades, the extension reads
  the student's own Result page on CUIMS once, paced like Marks View, and then that page's
  Session view for a newer semester CUIMS has not added to it yet; opening either on
  CUIMS hands it over without a request. Only each semester's subjects, credits, grades,
  SGPA and the CGPA are kept, in local extension storage; the name, photo and other
  details on that page are not. The SGPA a semester needs is worked out on the device.
- **LMS deadlines.** When the student opens the Due tab (or presses Refresh there), the
  extension loads one `lms.cuchd.in` page in the browser's existing LMS session to get its
  session key, and asks the LMS's own calendar service for the student's upcoming
  assignments and quizzes, at most every two minutes. While an LMS page is open, that
  page hands the session key over and the same service call is made at most every half
  hour. The session key is not stored; the deadlines (activity, course, due time, link)
  are kept in local extension storage. The extension never signs into the LMS by itself.
  Add to calendar builds an .ics file on the device.
- **Since you last looked** keeps a small local record of the attendance counts, leave
  states and posted marks the student last saw, to show what changed. **Worth checking**
  compares the stored class record with the stored leave and CU's calendar on the device.
  Copy list puts that list on the clipboard only when the student presses it.
- **Medical Leave.** On CUIMS's Medical Leave page the extension may fill the From and To
  dates when the student presses Fill From and To. It never presses Proceed or Save and
  never uploads anything.
- **GPA calculator.** What the student types into the Marks tab's GPA calculator
  (subjects, credits, expected grades, earlier SGPAs, a target CGPA) is kept in local
  extension storage so it is there next time, and is cleared with the student's other
  reads when the saved UID changes or Clear login is pressed. The figures are worked out
  on the device; the calculator makes no request.
- **Credits from My Courses.** On CUIMS's My Courses and Lecture Plan page, the course
  list (code, name, section, type) is kept in local extension storage when the page opens,
  with no request. When the student presses Read on the card there, the extension makes
  the page's own Download PDF postback for each course not read yet, one every eight
  seconds, stopping at the first answer that is not a PDF, and reads each lecture plan on
  the device. Only the course's credits, its lecture/tutorial/practical split, its types
  and its assessment model (exam names with their maximum and weighted marks, which the
  Marks tab and Marks View use to weigh that course's marks) are kept;
  the PDF itself, staff names and everything else in it are not. No file is downloaded
  and nothing is saved on CUIMS. This is cleared with the student's other reads.
- **Last Bench theme.** Its handwriting font (Kalam, by Indian Type Foundry, under the SIL
  Open Font License) is bundled in the extension and loaded from it; no font is fetched
  from the web.
- **Toolbar badge.** The icon may show how many subjects are under the student's goal,
  worked out from the stored attendance. It can be turned off in Settings.
- **Page changes.** When a CUIMS page no longer has the controls the extension knows, it
  keeps that page's structure (element ids, title and number of tables; no text or
  values) locally so Copy details can include it in a report the student chooses to send.
- **Send to phone.** Settings can show the saved attendance, timetable with rooms, exam
  dates, LMS deadlines, CGPA, goal and theme as a QR code or link for CUIMS Clear's phone
  web app. The UID, password, names and CUIMS tokens are not in it. The code is made on the
  device only when the student presses Show code, and it sits after the # of the link,
  which browsers do not send to the site. The phone keeps it in its own browser storage;
  the app has no server or analytics. Anyone given the code or link can read what it holds.

None of this is sent to the developer or anywhere else.

Contact: arshgill6120@gmail.com

Last updated: 31 December 2026.
