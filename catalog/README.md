# Catalog

The apps the Hub can install, one folder for each version: `<id>/<version>/`, with the `coreloom.yaml`
and the `compose.yaml` that the app published. It comes inside the image of the Hub, which refuses to
start when something in it is wrong.

To add a version, copy both files from the release of the app, as they are: they name its exact
images, which must be public.

Never change or remove a version that was released: people have it installed, and the Hub reads here
what it needs.
