def search(request):
    if request.headers.get("hx-request"):
        name = request.headers.get("HX-Trigger-Name")
        who = request.headers.get("HX-Trigger")
        resp = render(request, "rows.html")
        resp.headers["HX-Trigger"] = "rowsChanged"
        resp.headers["HX-Trigger-After-Settle"] = "done"
        return resp


def fasthtml_view():
    return Button("Go", hx_post="/go", hx_vars="a: 1")
