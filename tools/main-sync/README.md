# Main system sync worker

Reads orders from the main (cloudbuzz) system (read-only) and pushes them to this app's `/api/main-orders/bulk`.

Run (Windows cmd):

    set MAIN_USER=<view-only username>
    set MAIN_PASS=<password>
    set PUSH_URL=http://localhost:5000/api/main-orders/bulk
    set PUSH_KEY=<same value as MAIN_SYNC_KEY in server/.env>
    node sync.js            (one run)
    node sync.js --watch    (repeat every 180 s)

Never commit usernames, passwords or orders_snapshot.json.
