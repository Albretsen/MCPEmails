export const providers = {
  "icloud/calendar": {
    "title": "Connect iCloud Calendar to AI with MCP",
    "description": "Check free time on your iCloud calendars in chat. Set up an Apple app-specific password and share busy times while keeping event titles private.",
    "h1": "Use iCloud Calendar with your AI assistant",
    "intro": "A calendar on your iPhone can belong to any of several accounts. Check which calendars sit under iCloud in the Calendar app before you connect. If your workspace offers Apple iCloud, you can share just the busy times from your family calendar.",
    "prompt": "Can I fit a 45-minute call between 3 and 5 pm tomorrow on my Family calendar? Use London time.",
    "answer": "Yes. Your Family calendar is busy until 3:30 pm. A call from 3:30 to 4:15 pm London time fits.",
    "steps": [
      "Sign in at account.apple.com. Under Sign-In and Security, create an app-specific password for MCPEmails.",
      "Open Calendars in MCPEmails, select your MCP key and choose Apple iCloud. Enter your Apple Account email and the app-specific password.",
      "Choose availability only for Family, save permissions and refresh the tools in your AI client."
    ],
    "caveat": "Availability includes the account and calendar name. Choose a neutral calendar name if the name itself reveals sensitive information.",
    "faq": [
      [
        "Why is my work calendar missing?",
        "Check the account heading in Apple Calendar. If the calendar belongs to Outlook, connect that account separately and use the same key to check both schedules."
      ],
      [
        "Why did my iCloud connection stop working after a password reset?",
        "Apple revokes app-specific passwords when you change or reset your primary password. Create a replacement and reconnect."
      ]
    ],
    "source": "https://support.apple.com/en-us/102654",
    "feature": "calendar"
  },
  "icloud/contacts": {
    "title": "Connect iCloud Contacts to ChatGPT & Claude",
    "description": "Search your iCloud Contacts from ChatGPT or Claude. Find saved email addresses by name using a hosted MCP server. No local installation required.",
    "h1": "Connect iCloud Contacts to ChatGPT and Claude",
    "intro": "Ask ChatGPT or Claude to find someone in your iCloud Contacts, even if you’ve never emailed them before. MCPEmails connects directly to Apple’s CardDAV service using an app-specific password.",
    "prompt": "Look up Riley in my iCloud address book. Show every match before I choose a recipient.",
    "answer": "I found Riley Hart at riley@example.org and Riley Shah at shah@example.org. Which one do you mean?",
    "steps": [
      "If CardDAV is available in your workspace, open Address books, choose your MCP key and give the connection a unique label.",
      "Create a dedicated app-specific password at account.apple.com. Apple requires two-factor authentication for this step.",
      "Choose CardDAV and Apple iCloud. Enter your Apple Account email and app-specific password, connect and refresh your AI client’s tools."
    ],
    "caveat": "CardDAV searches all address books available to the connected account. The list you viewed on your iPhone does not limit the search.",
    "faq": [
      [
        "Do I need to enter an iCloud server address?",
        "The Apple iCloud preset starts discovery at contacts.icloud.com. Select the preset and supply your credentials in the dashboard."
      ],
      [
        "Why does a saved card give no result?",
        "On your iPhone, open Contacts, tap Lists and check All iCloud. A contact saved only in a work account won’t appear in an iCloud search. Make sure the card includes an email address."
      ]
    ],
    "source": "https://support.apple.com/en-us/102654",
    "feature": "contacts"
  },
  "outlook/calendar": {
    "title": "Connect Outlook Calendar to AI with MCP",
    "description": "Check your Outlook schedule from chat through Microsoft Graph. Select calendars for your MCP key and choose when your assistant can see meeting details.",
    "h1": "Check your Outlook calendar from chat",
    "intro": "If your workspace offers Microsoft Outlook, sign in to the Microsoft account that owns the schedule. MCPEmails uses Microsoft Graph to look up events. You can give your assistant enough detail to prepare for a meeting or limit it to checking busy times.",
    "prompt": "List Thursday’s meetings on my Outlook calendar before noon in New York time. Flag any overlap.",
    "answer": "Design review runs from 9 to 10 am and planning runs from 9:45 to 10:30 am. They overlap by 15 minutes.",
    "steps": [
      "Open Calendars, choose the MCP key used by your assistant and select Microsoft Outlook.",
      "Choose read access, sign in to the intended Microsoft account and review the requested calendar permissions.",
      "Allow event reading on the calendar you want to check. Save permissions and refresh the tools in your client."
    ],
    "caveat": "A successful Microsoft sign-in leaves calendars private until you grant access to individual calendars.",
    "faq": [
      [
        "Why can my assistant see a conflict but no meeting names?",
        "Availability access exposes busy intervals. Grant read access to that calendar if you want your assistant to identify the overlapping meetings."
      ],
      [
        "Does connecting Outlook mail cover my schedule?",
        "Calendar access is separate. Open Calendars to authorize Microsoft Graph for your schedule, even if you already read Outlook mail in chat."
      ]
    ],
    "source": "https://learn.microsoft.com/en-us/graph/api/calendar-list-calendarview?view=graph-rest-1.0",
    "feature": "calendar"
  },
  "outlook/contacts": {
    "title": "Search Outlook Contacts with AI via MCP",
    "description": "Find Outlook contacts in chat. Learn when to include subfolders, how Microsoft directory searches work and which permissions need administrator consent.",
    "h1": "Search Outlook contacts and folders with AI",
    "intro": "If you keep suppliers in a separate Outlook folder, a search of your default contacts can miss them. Where Microsoft Outlook is available in Address books, you can include folders and decide separately whether to search your organization.",
    "prompt": "Search my Outlook contacts, including connected subfolders, for Marin. Show the matching addresses.",
    "answer": "I found two matches, Marin Cole at cole@example.org and Marin Bell at bell@example.org.",
    "steps": [
      "Choose your MCP key in Address books. Select Microsoft Outlook and give this connection a unique label.",
      "Enable Outlook subfolders if you file contacts outside the default folder. Leave directory options off for a personal address book.",
      "Sign in to Microsoft, review the permissions and refresh your assistant’s tools. Test with a name you saved in a subfolder."
    ],
    "caveat": "Folder searches have limits. A missing result in a large folder tree is worth checking in Outlook before creating another contact.",
    "faq": [
      [
        "How can I find a coworker I never saved?",
        "On a work or school account, enable directory search if permitted. Microsoft receives your search query."
      ],
      [
        "Who can authorize organizational contacts?",
        "A tenant administrator must consent to access organization-managed contacts. This option is separate from searching user profiles or personal folders."
      ]
    ],
    "source": "https://learn.microsoft.com/en-us/graph/api/contactfolder-list-contacts?view=graph-rest-1.0",
    "feature": "contacts"
  },
  "caldav": {
    "title": "Connect a CalDAV server to AI with MCP",
    "description": "Use CalDAV to check busy times in chat. Find your server’s discovery URL, connect with an app password and choose which calendars your assistant can read.",
    "h1": "Connect a CalDAV calendar to your AI assistant",
    "intro": "CalDAV lets calendar clients find calendars on a server. If your workspace offers Other CalDAV server, you can use your provider’s discovery address even when its name is missing from the preset list.",
    "prompt": "Check my Studio calendar for a two-hour opening on Friday between 9 am and 4 pm Berlin time.",
    "answer": "The Studio calendar is free from 11 am to 1 pm Berlin time on Friday.",
    "steps": [
      "Get the public HTTPS CalDAV address and an app password from your provider. Verify the hostname before entering credentials.",
      "In Calendars choose your key and Other CalDAV server. Enter the URL, username and app password. Add your calendar email if your username is not an email address.",
      "Connect and select availability access for one calendar. Save, refresh your AI client’s tools and check a day with a known event."
    ],
    "caveat": "The server must be reachable over public HTTPS on the standard port. A server that only works through your home network or VPN will fail discovery.",
    "faq": [
      [
        "What happens if I enter only the hostname with https://?",
        "MCPEmails tries /.well-known/caldav. If your provider publishes a different discovery path, enter its full HTTPS URL."
      ],
      [
        "Can I paste an ICS subscription link?",
        "An ICS feed supplies event data. Setup needs a CalDAV endpoint that can discover the calendars available to your account."
      ]
    ],
    "source": "https://www.rfc-editor.org/rfc/rfc6764",
    "feature": "calendar"
  },
  "carddav": {
    "title": "Search CardDAV contacts with AI via MCP",
    "description": "Connect a CardDAV address book to your AI assistant. Check the discovery URL, test a saved address and understand which books are included in a search.",
    "h1": "Search a CardDAV address book from chat",
    "intro": "CardDAV lets an assistant look up email addresses stored on your provider’s server. When your workspace offers CardDAV, choose a preset or supply your server’s discovery URL. A known contact makes a good first test.",
    "prompt": "Search only the CardDAV connection labeled Club for lee@example.org. What name is saved?",
    "answer": "The Club address book lists lee@example.org under Sam Lee.",
    "steps": [
      "In Address books select your MCP key, enter a unique label and choose CardDAV.",
      "Select Other CardDAV for a custom host. Enter the trusted public HTTPS endpoint, username and dedicated app password.",
      "Connect, refresh your assistant’s tools and search by a complete email address. Compare the result with the card on your server."
    ],
    "caveat": "Connecting checks that the server can list address books. A lookup also requires the server to support contact queries.",
    "faq": [
      [
        "Which discovery URL should I use?",
        "A root URL such as https://dav.example.org defaults to /.well-known/carddav. Enter a full path if your administrator supplies a different discovery endpoint."
      ],
      [
        "Can I share only one collection?",
        "The connection searches all books accessible to that account. For a narrower search boundary, use an account that can access only the intended collection."
      ]
    ],
    "source": "https://www.rfc-editor.org/rfc/rfc6764",
    "feature": "contacts"
  },
  "yahoo/contacts": {
    "title": "Find Yahoo Contacts with AI via CardDAV",
    "description": "Check whether your Yahoo account supports CardDAV, create an app password and test a saved address. Learn when a vCard import can help with lookup.",
    "h1": "Look up Yahoo Contacts in chat",
    "intro": "The Yahoo preset in MCPEmails uses CardDAV. If your workspace offers it, check that your Yahoo account can issue an app password and accepts CardDAV connections. A working mail connection alone cannot establish either point.",
    "prompt": "Search my Yahoo address book for Kim. Show matching names and emails without drafting anything.",
    "answer": "I found Kim Rey at kim@example.org and Pat Kim at pat@example.org.",
    "steps": [
      "Open Yahoo Account Security and generate a third-party app password for this connection.",
      "In Address books choose an MCP key and a unique label. Select CardDAV, then Yahoo, and enter your full Yahoo address and app password.",
      "Connect, refresh your client’s tools and test with an address you can see in Yahoo Contacts."
    ],
    "caveat": "If Yahoo blocks CardDAV, a compatible vCard file can provide a read-only snapshot where imports are enabled. A CSV file needs conversion before import.",
    "faq": [
      [
        "Why can I read Yahoo Mail but see no contacts?",
        "Mail and contacts use separate connections. Check that the Yahoo address book is linked to the key your assistant uses."
      ],
      [
        "Will an imported address change when I edit Yahoo Contacts?",
        "An import keeps the names and email addresses from the file. To pick up later edits, replace the snapshot with a new import."
      ]
    ],
    "source": "https://help.yahoo.com/kb/SLN15241.html",
    "feature": "contacts"
  },
  "google/calendar": {
    "title": "Connect Google Calendar to Claude and ChatGPT via MCP",
    "description": "Find free time in Google Calendar or propose a change to an event without guests. Review each change before your assistant applies it.",
    "h1": "Plan your day with Google Calendar",
    "intro": "Ask for a free half hour, then set aside time for focused work. You can share just your busy times or let your assistant propose changes to events without guests.",
    "prompt": "Check my primary Google calendar for a 30-minute opening after lunch tomorrow, between 1 and 4 pm in Paris.",
    "answer": "The first opening I found is 1:30 to 2 pm Paris time on your primary calendar.",
    "steps": [
      "In Calendars, choose Google Calendar and one MCP key or All my keys. New connections default to “See details and request changes”. Choose read-only access if you only want lookups.",
      "Check whether to share your primary calendar before signing in to Google. Other calendars start private. After sign-in, choose access for each calendar and refresh your assistant’s tools.",
      "Ask for a change. Open the review link, check the calendar, time zone and details, then approve once. Return to chat and ask your assistant to apply it within 10 minutes of the proposal."
    ],
    "caveat": "Approval alone leaves your calendar unchanged. You can create, edit, reschedule or cancel events without guests. Invitations and RSVP replies are unavailable.",
    "faq": [
      [
        "Does this also connect Gmail?",
        "No. Google’s event permission covers the account. Each MCP key can only use the calendars and access levels you share with it."
      ],
      [
        "Why can my assistant only read events?",
        "Existing connections keep their permissions. Enable reviewed changes in the account settings, approve Google access if prompted and allow change requests for the calendar on your key."
      ]
    ],
    "source": "https://developers.google.com/workspace/calendar/api/auth",
    "feature": "calendar"
  },
  "google/contacts": {
    "title": "Search Google Contacts in Claude and ChatGPT via MCP",
    "description": "Find names and email addresses in saved Google Contacts. Connect an address book separately from Gmail with read-only access.",
    "h1": "Find the right address in Google Contacts",
    "intro": "Look up someone you saved on your phone, even if you’ve never emailed them. Your assistant can search saved names and email addresses with read-only access.",
    "prompt": "Search Google Contacts for Alex. Show the matches and let me pick the address.",
    "answer": "I found Alex Day at day@example.org and Alex Park at park@example.org. Which address should I use?",
    "steps": [
      "Open Contacts, then Address books. Choose Add address book and select Google Contacts.",
      "Choose one MCP key or All my keys. The account name is optional. Select Connect and sign in to the Google account that holds your contacts.",
      "Refresh your assistant’s tools. Ask it to search your saved Google Contacts by name or email and show you the matches."
    ],
    "caveat": "Your assistant cannot add, edit or delete Google contacts. Gmail and Google Calendar each require a separate connection.",
    "faq": [
      [
        "Why is a familiar address missing?",
        "Search covers saved contacts only. Other Contacts and the Google Workspace directory are excluded. Save the person in Google Contacts first."
      ],
      [
        "Will a new key inherit access?",
        "No. All my keys covers eligible personal keys you have now. Share the address book separately with any key you create later."
      ]
    ],
    "source": "https://developers.google.com/people/api/rest/v1/people.connections/list",
    "feature": "contacts"
  },
  "fastmail/calendar": {
    "title": "Connect Fastmail Calendar to AI with CalDAV",
    "description": "Check Fastmail calendars in chat with CalDAV. Choose the right app password, verify plan support and share busy times from selected calendars only.",
    "h1": "Check Fastmail Calendar from chat",
    "intro": "If your workspace offers Fastmail calendars, use the Fastmail preset to connect over CalDAV. You can share a work calendar and a personal calendar with different permissions, then ask for a time that fits both.",
    "prompt": "Check my Fastmail Work and Home calendars. Can I take a call from 2 to 3 pm Sydney time on Monday?",
    "answer": "Work is clear, but Home is busy until 2:15 pm. Both calendars are free from 2:15 to 3 pm.",
    "steps": [
      "Create a Fastmail app password with calendar access. Give it a name you can recognize later.",
      "In Calendars choose your MCP key and Fastmail. Enter your full Fastmail login and the new app password.",
      "Choose availability for both calendars and save permissions. Refresh your AI client’s tools before checking for conflicts."
    ],
    "caveat": "Fastmail Basic excludes CalDAV and app passwords. Check your plan if you cannot generate a password.",
    "faq": [
      [
        "Can I use a mail-only app password?",
        "Calendar discovery requires calendar access. Create an app password with the appropriate permission in Fastmail."
      ],
      [
        "Why did the search miss an event on Home?",
        "Make sure Home and Work both allow at least availability access on the same key. Include both calendar names in your request."
      ]
    ],
    "source": "https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords",
    "feature": "calendar"
  },
  "fastmail/contacts": {
    "title": "Find Fastmail Contacts with AI via CardDAV",
    "description": "Search Fastmail Contacts by name or email address in chat. Set up a CardDAV app password, check plan eligibility and test a lookup in a labeled account.",
    "h1": "Search Fastmail Contacts with your AI assistant",
    "intro": "A name can appear in several address books with different addresses. If your workspace offers CardDAV, label the Fastmail connection so you can tell your assistant exactly where to look.",
    "prompt": "Search only my Fastmail account labeled Freelance for Robin. Which address is saved there?",
    "answer": "Freelance lists Robin May at robin@example.org.",
    "steps": [
      "Generate a Fastmail app password with contacts access. Keep the password in the dashboard setup flow and out of chat.",
      "Open Address books, select your key and give the connection a unique label. Choose CardDAV and Fastmail.",
      "Enter your full Fastmail username and app password. Connect, refresh your tools and ask for a lookup using the label."
    ],
    "caveat": "Fastmail Basic excludes CardDAV. On eligible plans, check that the app password includes contacts access if authentication fails.",
    "faq": [
      [
        "Which Fastmail address should I enter?",
        "Use the full username you sign in with, including the domain. A sending alias may deliver mail without being a valid login."
      ],
      [
        "Does a label select one Fastmail address book?",
        "The label identifies the account connection. Searches can include all address books the account can access."
      ]
    ],
    "source": "https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords",
    "feature": "contacts"
  },
  "nextcloud/calendar": {
    "title": "Connect Nextcloud Calendar to AI via CalDAV",
    "description": "Check a Nextcloud calendar in chat. Find the correct installation URL, create a device password and choose which calendars can share availability.",
    "h1": "Connect Nextcloud Calendar to your AI assistant",
    "intro": "If your workspace offers Nextcloud, the calendar preset can build the CalDAV path from the URL of your installation. Include the subdirectory if your server runs under a path such as /cloud.",
    "prompt": "Find a free hour on my Nextcloud Workshop calendar on Tuesday morning between 8 and noon Oslo time.",
    "answer": "Workshop has a free hour from 10 to 11 am Oslo time on Tuesday.",
    "steps": [
      "Create a device-specific password in your Nextcloud security settings. Copy it while it is visible.",
      "Open Calendars, choose your key and Nextcloud. Enter the installation URL, username, device password and calendar email if your login is a short username.",
      "Connect, select availability for Workshop and save permissions. Refresh your AI client’s tools."
    ],
    "caveat": "A private network address will fail even if the calendar opens in your browser. MCPEmails needs a public HTTPS endpoint with a trusted certificate.",
    "faq": [
      [
        "Which URL works for a subdirectory installation?",
        "For https://cloud.example.org/cloud/ the preset uses /cloud/remote.php/dav/. Leave the calendar app’s browser path out of the URL."
      ],
      [
        "Do I have to disable two-factor authentication?",
        "Keep it on. Nextcloud supports device-specific passwords for clients that connect while two-factor authentication is enabled."
      ]
    ],
    "source": "https://docs.nextcloud.com/server/latest/user_manual/en/session_management.html",
    "feature": "calendar"
  },
  "nextcloud/contacts": {
    "title": "Search Nextcloud Contacts with AI via CardDAV",
    "description": "Look up email addresses from Nextcloud Contacts in chat. Configure the CardDAV endpoint, verify shared address books and test a search with a known card.",
    "h1": "Look up Nextcloud Contacts from chat",
    "intro": "A Nextcloud account can have personal and shared address books. When CardDAV is available, check which books the account can see before connecting it. Use a dedicated account for a team directory if you want to keep personal cards separate.",
    "prompt": "Look up Kai in my Nextcloud team contacts. Show the matching names and addresses.",
    "answer": "I found Kai Lin at lin@example.org and Kai Fox at fox@example.org.",
    "steps": [
      "In Nextcloud, check the intended address books and create a device password under Security.",
      "In Address books select your MCP key, add a unique label and choose CardDAV, then Nextcloud.",
      "Enter the public HTTPS installation URL, Nextcloud username and device password. Connect, refresh your tools and test a known card."
    ],
    "caveat": "The preset appends remote.php/dav/ to the installation URL. A link to the Contacts web interface points to a different path.",
    "faq": [
      [
        "Why is a shared address book missing?",
        "Sign in to Nextcloud with the same username and check the share and the card’s email field. A connection can only search books available to that user."
      ],
      [
        "How can I revoke this connection separately?",
        "Use a dedicated device password. Revoke that password in Nextcloud’s security settings and disconnect the corresponding account in MCPEmails."
      ]
    ],
    "source": "https://docs.nextcloud.com/server/latest/user_manual/en/session_management.html",
    "feature": "contacts"
  }
};
