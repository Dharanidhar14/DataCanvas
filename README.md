# DataCanvas

DataCanvas is a beginner-friendly full-stack analytics dashboard for uploading CSV files and instantly exploring the data with KPIs, charts, statistics, search, filtering, and exports.

## Features

- CSV upload with automatic header detection
- KPI cards for rows, columns, missing values, and numeric fields
- Bar chart, pie chart, line chart, and area chart
- Automatic numeric column detection
- Summary statistics for numeric columns
- Search, column filter, and sortable data table
- Recent uploads list
- JSON and CSV export
- Responsive layout
- Dark mode

## Tech Stack

### Frontend

- React
- TypeScript
- Vite
- Tailwind CSS
- Recharts

### Backend

- FastAPI
- Pandas
- SQLite

## Screenshots

Add screenshots here after running the app.

```text
screenshots/
  dashboard.png
  upload-results.png
```

## How to Run the Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

The backend runs at:

```text
http://127.0.0.1:8000
```

## How to Run the Frontend

```bash
cd frontend
npm install
npm run dev
```

The frontend runs at:

```text
http://127.0.0.1:5173
```

## Sample CSV Example

Save this as `sample.csv` and upload it in the dashboard:

```csv
Name,Sales,Profit
A,1200,300
B,1800,450
C,900,150
```

Expected result:

- Columns: `Name`, `Sales`, `Profit`
- Numeric columns: `Sales`, `Profit`
- Charts use the numeric columns
- Summary statistics calculate for `Sales` and `Profit`
- Table displays each CSV row

## Project Structure

```text
DataCanvas/
  backend/
    main.py
    requirements.txt
    data/
      datacanvas.db
      uploads/
  frontend/
    src/
      App.tsx
      main.tsx
      styles.css
      types.ts
    index.html
    package.json
    tailwind.config.js
    tsconfig.json
    vite.config.ts
  README.md
```

## Future Improvements

- Save and reopen previous upload summaries from the UI
- Add chart column selectors
- Support larger CSV previews with pagination
- Add data cleaning suggestions
- Add downloadable chart images
- Add authentication for multi-user dashboards
- Add automated backend and frontend tests
