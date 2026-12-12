# Mailhelp — Local Email Risk Analysis Workspace

Mailhelp is a local email analysis and data exploration project. It includes 12 navigable screens for email review, optional Gmail read access, CSV analysis, evaluation, sender summaries, signal explanations, review queue, and local service settings. The single-email checker runs in the browser; CSV dataset analysis uses a local Python service with pandas, NumPy, and Matplotlib. Nothing is sent to a hosted Mailhelp service.

## Run it

Double-click **Start Mailhelp.command** to start the website and Python analysis API, then open the app. If macOS asks, allow the script to run. Install the Python packages first:

```sh
python3 -m pip install -r requirements.txt
```

To start manually, open two Terminal windows in the project folder. Run `python3 -m http.server 8000 --bind 127.0.0.1` in one, and `python3 mailhelp_api.py --host 127.0.0.1 --port 8005` in the other. Then open `http://localhost:8000`. If either port is occupied by an older service, use **Start Mailhelp.command**; it finds a free local port for the updated website and Python API without stopping the other service. The analysis API is local and accepts requests only from Mailhelp's loopback ports.

## What it does today

- Provides a 12-screen workspace: Overview, Email Analyzer, Gmail Inbox, Dataset Lab, Dataset Explorer, Model Evaluation, Sender Insights, Review Queue, Signal Library, Analytics, Methodology, and Settings.
- Includes a local human review queue. Open a message, save it for review, record a corrected category and reviewer note, then export or remove the saved item. Queue data stays in this browser's local storage.
- Dataset Explorer can export the current search/category/review filter as its own CSV file.
- Calculates a confusion matrix, accuracy, per-category precision/recall/F1, and macro F1 when a CSV contains valid expected labels. These metrics measure only agreement with the supplied dataset labels.
- Filters and searches analyzed emails, summarizes sender domains, and visualizes category and rule-strength distributions.

- Checks text against an editable set of common spam and scam phrases in `app.js`.
- Shows a short, extractive email summary, matched phrases, and why each phrase may be concerning. Summaries are selected from the message text locally; no email content is sent to an AI service.
- The single-email analyzer runs in the browser. Uploaded CSV data is sent only to the local Python server on this computer for analysis; it is not sent to an external app server.
- Includes sample emails so you can explore each result.
- Analyzes a CSV dataset locally, shows Ham/Spam/Scam totals and a Matplotlib category chart, compares optional expected labels, flags weak or ambiguous messages for review, and exports a results CSV with a mail summary and rule strength.
- Can list up to 15 recent inbox messages and analyze their text after you connect Gmail.

## Demo with an email dataset

The included sample dataset and Matplotlib chart load automatically when the app opens. Click **Run sample dataset** to reload the demonstration, or use **Download sample CSV** and open `sample_emails.csv`. It has `sender`, `subject`, `body`, and `expected_category` columns. To analyze your own CSV, include a `body` (or `message`/`email`) column; `subject` and `sender` are optional. `expected_category` is optional and should contain `ham`, `spam`, or `scam` if you want the app to show a label-match percentage for your classroom demonstration.

Choose the CSV under **Analyze a sample email dataset**. The local Python server uses pandas to read and summarize up to 5,000 rows and 5 MB, NumPy to apply the category and review rules, and Matplotlib to draw the Ham, Spam, and Scam bar chart shown in the results. Mailhelp displays category counts and the first 500 rows, and lets you download results for every row. The label-match percentage compares the rule-based prediction with valid labels in your file; it is a dataset metric, not evidence of real-world accuracy. The included sample messages were written to demonstrate the rules, so their score should not be presented as general accuracy. Rule signal strength is a qualitative summary of phrase weights, not a calibrated probability.

## Set up Gmail access

1. In [Google Cloud Console](https://console.cloud.google.com/), create or choose a project and enable the Gmail API.
2. Configure the OAuth consent screen. While testing, add your Google account as a test user.
3. Create an OAuth client ID of type **Web application**. Add `http://localhost:8000` under **Authorized JavaScript origins**.
4. Paste the client ID into `config.js` as the value for `MAILGUARD_GOOGLE_CLIENT_ID`. It is a public client ID; never add a client secret to browser code.
5. Run the website above, open the localhost URL, and choose **Connect Gmail**. Google will show the consent screen for the read-only `gmail.readonly` scope.

The Gmail prototype requests access only after the click. Its short-lived access token stays in page memory; it is not saved in local storage or sent to the Python dataset API. Gmail grants read-only access to message content, and single-message analysis happens in your browser. The integration loads the latest 15 inbox messages on connect or refresh.

Google classifies `gmail.readonly` as a restricted scope. A public app may need Google's verification and, depending on how it stores or transmits Gmail data, a security assessment. Google's current guidance recommends an authorization-code flow with PKCE and a backend for production deployments; this front-end token flow is intended for local experimentation.

This is a transparent rule-based prototype, not a trained spam filter. It can miss harmful messages and can flag harmless ones. The verdict is a clue, not a guarantee.

For a stronger detector, add labeled training data and evaluate false positives and false negatives, and consider sender authentication and URL reputation in addition to keywords.
