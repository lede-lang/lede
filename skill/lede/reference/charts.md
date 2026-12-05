# Lede reference: donut and sparkline
A donut shows shares of one whole; a sparkline shows a trend beside a kpi value.
```lede
data cost = item,usd; Compute,42; Storage,18; Network,9
chart donut cost title="Spend" unit=$
data p99 = week,ms; W1,140; W2,152; W3,171
kpi Latency | =p99.ms | | | spark=p99.ms
```
`chart donut` takes one column of 2 to 8 values, none negative; more rows fold into Other. `spark=DATA.column` goes after the value; the line has no scale, so keep the value and change.
<!-- teaches: donut, spark= -->
